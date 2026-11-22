'use strict';
const net = require('node:net');
const { isPublicAddress } = require('./addresses.js');

// Limits of one preview. The title sits in the page head, so half a megabyte is plenty; a slow or endless page
// must not hold a request (or memory) for long, and a redirect chain must end.
const MAX_BYTES = 512 * 1024;
const TIMEOUT_MS = 5000;
const MAX_REDIRECTS = 5;
const MAX_TITLE_CHARS = 200;
const REDIRECTS = new Set([301, 302, 303, 307, 308]);

class PreviewError extends Error {}

// The http(s) URL object for a string, or null.
function webUrl(text, base) {
  try {
    const url = new URL(text, base);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url : null;
  } catch {
    return null;
  }
}

// A host may be fetched only when every address it has is publicly routable: the fetcher may connect to any of them.
async function isAllowedHost(url, resolve) {
  const host = url.hostname.replace(/^\[(.*)\]$/, '$1');
  if (!host) return false;
  let addresses;
  if (net.isIP(host)) {
    addresses = [host];
  } else {
    try {
      addresses = await resolve(host);
    } catch {
      return false;
    }
  }
  return Array.isArray(addresses) && addresses.length > 0 && addresses.every(isPublicAddress);
}

function header(headers, name) {
  const value = headers?.[name];
  return Array.isArray(value) ? value[0] : value;
}

// The text of the first <title> element, normalized as the specification says, or null. Plain index scans only:
// a hostile page must not be able to make title extraction slow.
function extractTitle(body) {
  const text = Buffer.isBuffer(body) ? body.toString('utf8') : String(body ?? '');
  const open = /<title(?=[\s>])/i.exec(text);
  if (!open) return null;
  const start = text.indexOf('>', open.index);
  if (start < 0) return null;
  const close = /<\/title\s*>/gi;
  close.lastIndex = start + 1;
  const end = close.exec(text);
  if (!end) return null;
  const inner = text.slice(start + 1, end.index);
  const title = Array.from(inner.replace(/\s+/g, ' ').trim()).slice(0, MAX_TITLE_CHARS).join('');
  return title || null;
}

// Fetches a page title, following redirects by hand so that every hop is checked before it is requested.
// Resolves to the title (or null); rejects with PreviewError when the page cannot be previewed.
async function fetchTitle(startUrl, { fetchPage, resolve, logger }) {
  let url = webUrl(startUrl);
  for (let hop = 0; hop <= MAX_REDIRECTS; hop += 1) {
    if (!url || !(await isAllowedHost(url, resolve))) throw new PreviewError('destination not allowed');
    let page;
    try {
      page = await fetchPage(url.href, { maxBytes: MAX_BYTES, timeoutMs: TIMEOUT_MS, redirect: 'manual' });
    } catch (error) {
      logger.warn('preview fetch failed', { host: url.host, error: error?.code ?? error?.name ?? 'error' });
      throw new PreviewError('fetch failed');
    }
    if (REDIRECTS.has(page?.status) && header(page.headers, 'location')) {
      url = webUrl(header(page.headers, 'location'), url);
      continue;
    }
    if (page?.status !== 200) throw new PreviewError(`status ${page?.status}`);
    return extractTitle(page.body);
  }
  throw new PreviewError('too many redirects');
}

module.exports = { fetchTitle, extractTitle, PreviewError, MAX_BYTES, TIMEOUT_MS, MAX_REDIRECTS };
