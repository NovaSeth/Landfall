'use strict';
const http = require('node:http');

const silentLogger = { info() {}, warn() {}, error() {} };
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const PAGE_SIZE = 50;

function createServer({ store, apiKeys, remote, httpGet, sleep = wait, clock = { now: () => Date.now() }, logger = silentLogger }) {
  let running = false;

  async function sync() {
    const headers = { Authorization: `Bearer ${remote.token}`, Accept: 'application/json' };
    let cursor = await store.getMeta('cursor');
    let url = `${remote.baseUrl}/projects/${remote.project}/issues?per_page=100&sort=updated&direction=desc`;
    if (cursor) url += `&since=${encodeURIComponent(cursor)}`;
    const stats = { pages: 0, fetched: 0, created: 0, updated: 0 };
    let rateWaits = 0;

    try {
      while (url) {
        let res;
        let failures = 0;
        for (;;) {
          try {
            res = await httpGet(url, { headers });
          } catch (error) {
            res = null;
          }
          if (res && (res.status === 429 || (res.status === 403 && res.headers['x-ratelimit-remaining'] === '0'))) {
            if (rateWaits >= 5) throw new Error('rate limited');
            rateWaits += 1;
            const retryAfter = res.headers['retry-after'];
            const reset = res.headers['x-ratelimit-reset'];
            let ms = 60000;
            if (retryAfter !== undefined) ms = parseInt(retryAfter, 10) * 1000;
            else if (reset !== undefined) ms = parseInt(reset, 10) * 1000 - clock.now();
            await sleep(ms);
            continue;
          }
          if (res && [301, 302, 307, 308].includes(res.status)) {
            if (!res.headers.location) throw new Error('redirect without location');
            url = new URL(res.headers.location, url).href;
            continue;
          }
          if (!res || res.status >= 500) {
            if (failures === 3) throw new Error(res ? `tracker answered ${res.status}` : 'tracker unreachable');
            await sleep(1000 * 2 ** failures);
            failures += 1;
            continue;
          }
          break;
        }
        if (res.status !== 200) throw new Error(`tracker answered ${res.status}`);
        let items;
        try {
          items = JSON.parse(res.body.toString());
        } catch {
          throw new Error('invalid JSON from tracker');
        }
        if (!Array.isArray(items)) throw new Error('tracker did not answer a list');

        for (const item of items) {
          const { id, number, title, state, labels, author, updated_at, body } = item;
          const existing = await store.get(id);
          await store.put({ id, number, title, state, labels, author, updated_at, body });
          if (existing) stats.updated += 1;
          else stats.created += 1;
          if (!cursor || updated_at > cursor) cursor = updated_at;
        }
        stats.pages += 1;
        stats.fetched += items.length;
        // Save progress after every page.
        if (cursor) await store.setMeta('cursor', cursor);

        const match = /<([^>]+)>;\s*rel="next"/.exec(res.headers.link || '');
        url = match ? new URL(match[1], url).href : null;
      }
    } catch (error) {
      await store.setMeta('lastRun', { at: new Date(clock.now()).toISOString(), result: 'failed' });
      return [502, { error: error.message, pages: stats.pages }];
    }
    await store.setMeta('lastRun', { at: new Date(clock.now()).toISOString(), result: 'ok' });
    return [200, stats];
  }

  return http.createServer(async (req, res) => {
    const send = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(JSON.stringify(body));
    };
    try {
      const url = new URL(req.url, 'http://localhost');
      const route = `${req.method} ${url.pathname}`;

      if (route === 'GET /health') return send(200, { ok: true });
      if (!['POST /sync', 'GET /sync/status', 'GET /issues', 'GET /labels'].includes(route)) return send(404, { error: 'not found' });

      const auth = req.headers.authorization || '';
      const user = auth.startsWith('Bearer ') ? apiKeys.lookup(auth.slice(7)) : null;
      if (!user) return send(401, { error: 'unauthorized' });

      if (route === 'POST /sync') {
        if (!user.admin) return send(403, { error: 'forbidden' });
        if (running) return send(409, { error: 'sync already running' });
        running = true;
        try {
          return send(...(await sync()));
        } finally {
          running = false;
        }
      }

      if (route === 'GET /sync/status') {
        const lastRun = await store.getMeta('lastRun');
        const cursor = await store.getMeta('cursor');
        return send(200, { lastRunAt: lastRun ? lastRun.at : null, lastResult: lastRun ? lastRun.result : null, cursor });
      }

      if (route === 'GET /issues') {
        const q = url.searchParams.get('q');
        const state = url.searchParams.get('state');
        const label = url.searchParams.get('label');
        const pageParam = url.searchParams.get('page') ?? '1';
        if (state && state !== 'open' && state !== 'closed') return send(400, { error: 'invalid state' });
        if (!/^\d+$/.test(pageParam) || Number(pageParam) < 1) return send(400, { error: 'invalid page' });
        const page = Number(pageParam);
        let issues = await store.list();
        if (q) issues = issues.filter((i) => i.title.toLowerCase().includes(q.toLowerCase()) || i.body.toLowerCase().includes(q.toLowerCase()));
        if (state) issues = issues.filter((i) => i.state === state);
        if (label) issues = issues.filter((i) => i.labels.includes(label));
        issues.sort((a, b) => (a.updated_at === b.updated_at ? b.id - a.id : a.updated_at < b.updated_at ? 1 : -1));
        return send(200, { page, total: issues.length, items: issues.slice((page - 1) * PAGE_SIZE, page * PAGE_SIZE) });
      }

      const counts = {};
      for (const issue of await store.list()) {
        for (const label of issue.labels) counts[label] = (counts[label] || 0) + 1;
      }
      const labels = Object.entries(counts).map(([label, count]) => ({ label, count }));
      labels.sort((a, b) => b.count - a.count || (a.label < b.label ? -1 : 1));
      return send(200, labels);
    } catch (error) {
      logger.error('request failed', { method: req.method, path: req.url, error: String(error) });
      if (!res.headersSent) return send(500, { error: 'internal error' });
      res.destroy();
    }
  });
}

module.exports = { createServer };
