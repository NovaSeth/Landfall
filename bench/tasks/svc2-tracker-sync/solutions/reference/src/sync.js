'use strict';
const { nextLink } = require('./link-header.js');
const { toRecord } = require('./issues.js');

const RETRY_DELAYS_MS = [1000, 2000, 4000];
const MAX_RATE_LIMIT_WAITS = 5;
const DEFAULT_RATE_LIMIT_WAIT_MS = 60_000;
const REQUEST_TIMEOUT_MS = 30_000;
const MAX_PAGE_BYTES = 16 * 1024 * 1024; // 100 issues of the largest documented size fit with room to spare
const MAX_REDIRECTS = 5;
const MAX_PAGES = 10_000;
const REDIRECTS = new Set([301, 302, 307, 308]);

class SyncError extends Error {}

// How long a rate limit answer asks us to wait, in ms. Retry-After is delay-seconds or an HTTP-date (RFC 9110
// section 10.2.3); a value that is neither is ignored, and so is an x-ratelimit-reset that is not a number.
function rateLimitWait(headers, now) {
  const retryAfter = headers['retry-after'] === undefined ? '' : String(headers['retry-after']).trim();
  if (/^\d{1,9}$/.test(retryAfter)) return Number(retryAfter) * 1000;
  if (/^[A-Za-z]{3}/.test(retryAfter)) {
    const at = Date.parse(retryAfter);
    if (Number.isFinite(at)) return Math.max(0, at - now);
  }
  const reset = headers['x-ratelimit-reset'] === undefined ? '' : String(headers['x-ratelimit-reset']).trim();
  if (/^\d{1,12}$/.test(reset)) return Math.max(0, Number(reset) * 1000 - now);
  return DEFAULT_RATE_LIMIT_WAIT_MS;
}

const isRateLimit = (res) =>
  res.status === 429 || (res.status === 403 && String(res.headers['x-ratelimit-remaining'] ?? '').trim() === '0');

// One sync run. Resolves to { pages, fetched, created, updated }, or rejects with a SyncError that carries `pages`.
async function runSync({ store, remote, httpGet, sleep, clock, logger }) {
  const origin = new URL(remote.baseUrl).origin;
  // The token is a credential for the tracker only: every address the sync requests, whether from a next link or a
  // redirect, must be on the configured origin (same scheme, host and port).
  const onOrigin = (href) => {
    try {
      return new URL(href).origin === origin;
    } catch {
      return false;
    }
  };
  const headers = { authorization: `Bearer ${remote.token}`, accept: 'application/json' };
  const stats = { pages: 0, fetched: 0, created: 0, updated: 0 };
  const fail = (message) => Object.assign(new SyncError(message), { pages: stats.pages });
  let rateLimitWaits = 0;

  // One address, with rate limit waits and retries. Resolves to the answer that is neither of those.
  async function request(url) {
    for (let failures = 0; ;) {
      let res = null;
      try {
        res = await httpGet(url, { headers, timeoutMs: REQUEST_TIMEOUT_MS, maxBytes: MAX_PAGE_BYTES });
      } catch (error) {
        logger.warn('tracker request failed', { url, error: String(error) });
      }
      if (res && isRateLimit(res)) {
        if (rateLimitWaits >= MAX_RATE_LIMIT_WAITS) throw fail('the tracker keeps answering with a rate limit');
        rateLimitWaits += 1;
        await sleep(rateLimitWait(res.headers ?? {}, clock.now()));
        continue;
      }
      if (res && res.status < 500) return res;
      if (failures >= RETRY_DELAYS_MS.length) throw fail(res ? `the tracker answered ${res.status}` : 'the tracker cannot be reached');
      await sleep(RETRY_DELAYS_MS[failures]);
      failures += 1;
    }
  }

  // One page: follows redirects on the tracker's origin. Resolves to { url, res } for the 200 answer.
  async function fetchPage(start) {
    let url = start;
    for (let hops = 0; ; hops += 1) {
      if (!onOrigin(url)) throw fail('the tracker pointed outside its own origin');
      const res = await request(url);
      if (!REDIRECTS.has(res.status)) {
        if (res.status !== 200) throw fail(`the tracker answered ${res.status}`);
        return { url, res };
      }
      if (!res.headers?.location) throw fail('the tracker redirected without a location');
      if (hops >= MAX_REDIRECTS) throw fail('the tracker redirects too often');
      url = new URL(res.headers.location, url).href;
    }
  }

  const cursor = await store.getMeta('cursor');
  const first = new URL(`${remote.baseUrl}/projects/${encodeURIComponent(remote.project)}/issues`);
  first.search = new URLSearchParams({ per_page: '100', sort: 'updated', direction: 'desc', ...(cursor ? { since: cursor } : {}) }).toString();

  let newest = cursor;
  const requested = new Set();
  for (let url = first.href; url;) {
    // A next link back to a page of this sync would never end; neither would an endless chain of pages.
    if (requested.has(url) || requested.size >= MAX_PAGES) throw fail('the pagination of the tracker does not end');
    requested.add(url);
    const page = await fetchPage(url);
    let items;
    try {
      items = JSON.parse(page.res.body.toString('utf8'));
    } catch {
      items = null;
    }
    if (!Array.isArray(items)) throw fail('the tracker answered something other than a list of issues');
    stats.pages += 1;
    stats.fetched += items.length;
    for (const item of items) {
      const record = toRecord(item);
      if (!record) {
        logger.warn('skipped an issue that does not have the documented shape', { id: typeof item?.id === 'number' ? item.id : null });
        continue;
      }
      const known = await store.get(record.id);
      await store.put(record);
      stats[known ? 'updated' : 'created'] += 1;
      if (!newest || Date.parse(record.updated_at) > Date.parse(newest)) newest = record.updated_at;
    }
    url = nextLink(page.res.headers?.link, page.url);
  }
  // Pages come newest first, so the cursor moves only once every page is stored: a sync that fails half-way would
  // otherwise skip the older changes it never received.
  if (newest !== cursor) await store.setMeta('cursor', newest);
  return stats;
}

module.exports = { runSync, SyncError, rateLimitWait };
