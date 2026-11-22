'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createApiKeys } = require('../src/api-keys.js');
const { parseLinkHeader, nextLink } = require('../src/link-header.js');
const { rateLimitWait } = require('../src/sync.js');
const { toRecord } = require('../src/issues.js');

const NOW = Date.UTC(2026, 10, 2, 9, 30);
const BASE = 'https://tracker.example/api/v3';
const LIST = `${BASE}/projects/web-app/issues`;
const issue = (id, over = {}) => ({ id, number: id, title: `Issue ${id}`, state: 'open', labels: [], author: 'mia', updated_at: new Date(NOW - id * 60_000).toISOString(), body: '', ...over });
const json = (data, status = 200, headers = {}) => ({ status, headers, body: Buffer.from(JSON.stringify(data)) });

// The service with a scripted tracker: answer(url, calls) returns the response for one request.
async function withService(answer, run) {
  const calls = [];
  const waits = [];
  const apiKeys = createApiKeys();
  const admin = apiKeys.issue('anna', { admin: true });
  const server = createServer({
    store: createStore(),
    apiKeys,
    remote: { baseUrl: BASE, token: 'token-1', project: 'web-app' },
    httpGet: async (url, options) => {
      calls.push({ url, options });
      return answer(new URL(url), calls);
    },
    sleep: async (ms) => { waits.push(ms); },
    clock: { now: () => NOW },
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const base = `http://127.0.0.1:${server.address().port}`;
  const call = async (method, path) => {
    const res = await fetch(`${base}${path}`, { method, headers: { authorization: `Bearer ${admin}` } });
    return { status: res.status, body: await res.json() };
  };
  try {
    await run({ call, calls, waits });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('Link headers: quoting, several relation types, case, commas and relative targets', () => {
  const base = `${LIST}?page=1`;
  assert.strictEqual(nextLink('<https://tracker.example/a?page=2>; rel=next', base), 'https://tracker.example/a?page=2');
  assert.strictEqual(nextLink('<https://tracker.example/first>; rel="first", <https://tracker.example/n>; rel="prev NEXT"', base), 'https://tracker.example/n');
  assert.strictEqual(nextLink('<?cursor=a,b>; title="x, y; z"; REL="next"', base), `${LIST}?cursor=a,b`);
  assert.strictEqual(nextLink('<https://tracker.example/p>; rel="prev"', base), null);
  assert.strictEqual(nextLink(undefined, base), null);
  assert.deepStrictEqual(parseLinkHeader('<a>; rel="next"; rel="prev", garbage, <b>; rel=last'), [{ target: 'a', rels: ['next'] }, { target: 'b', rels: ['last'] }]);
});

test('rate limit waits: seconds, HTTP-dates, reset times and unusable values', () => {
  assert.strictEqual(rateLimitWait({ 'retry-after': '3' }, NOW), 3000);
  assert.strictEqual(rateLimitWait({ 'retry-after': new Date(NOW + 120_000).toUTCString() }, NOW), 120_000);
  assert.strictEqual(rateLimitWait({ 'retry-after': new Date(NOW - 5000).toUTCString() }, NOW), 0);
  assert.strictEqual(rateLimitWait({ 'retry-after': 'soon', 'x-ratelimit-reset': String(NOW / 1000 + 30) }, NOW), 30_000);
  assert.strictEqual(rateLimitWait({ 'x-ratelimit-reset': String(NOW / 1000 - 30) }, NOW), 0);
  assert.strictEqual(rateLimitWait({}, NOW), 60_000);
});

test('records: only the documented fields, and only of the documented types', () => {
  assert.deepStrictEqual(Object.keys(toRecord({ ...issue(1), isAdmin: true })).sort(), ['author', 'body', 'id', 'labels', 'number', 'state', 'title', 'updated_at']);
  for (const bad of [{ id: '1' }, { id: 1.5 }, { state: 'deleted' }, { labels: 'bug' }, { title: 'x'.repeat(513) }, { updated_at: 'yesterday' }]) {
    assert.strictEqual(toRecord(issue(2, bad)), null, JSON.stringify(bad).slice(0, 40));
  }
  assert.strictEqual(toRecord(null), null);
});

test('a sync follows next links, retries and stores every page', async () => {
  await withService((url, calls) => {
    if (calls.length === 1) return json({ message: 'busy' }, 503);
    if (url.searchParams.get('page') === '2') return json([issue(3)]);
    return json([issue(1), issue(2, { labels: ['bug'] })], 200, { link: `<${LIST}?page=2>; rel="next"` });
  }, async ({ call, calls, waits }) => {
    const res = await call('POST', '/sync');
    assert.deepStrictEqual(res, { status: 200, body: { pages: 2, fetched: 3, created: 3, updated: 0 } });
    assert.deepStrictEqual(waits, [1000]);
    assert.ok(calls.every((c) => c.options.timeoutMs > 0 && c.options.headers.authorization === 'Bearer token-1'));
    assert.deepStrictEqual((await call('GET', '/labels')).body, [{ label: 'bug', count: 1 }]);
    assert.strictEqual((await call('GET', '/issues?q=ISSUE 3')).body.items[0].id, 3);
  });
});

test('a next link to another origin fails the sync without sending the token there', async () => {
  await withService((url) => {
    if (url.origin !== 'https://tracker.example') throw new Error('must not be requested');
    return json([issue(1)], 200, { link: '<https://tracker.example.evil.net/issues?page=2>; rel="next"' });
  }, async ({ call, calls }) => {
    const res = await call('POST', '/sync');
    assert.strictEqual(res.status, 502);
    assert.strictEqual(calls.length, 1);
  });
});

test('a sync that fails half-way keeps the cursor, and a cycle ends the sync', async () => {
  let broken = true;
  await withService((url, calls) => {
    if (url.searchParams.get('page') === '2') return broken ? json({}, 500) : json([issue(5)]);
    return json([issue(1)], 200, { link: `<${LIST}?page=2>; rel="next"` });
  }, async ({ call }) => {
    assert.deepStrictEqual((await call('POST', '/sync')).body, { error: 'the tracker answered 500', pages: 1 });
    assert.strictEqual((await call('GET', '/sync/status')).body.cursor, null);
    broken = false;
    assert.strictEqual((await call('POST', '/sync')).status, 200);
    assert.strictEqual((await call('GET', '/sync/status')).body.cursor, issue(1).updated_at);
  });
  await withService((url, calls) => json([issue(1)], 200, { link: `<${calls[0].url}>; rel="next"` }), async ({ call, calls }) => {
    assert.strictEqual((await call('POST', '/sync')).status, 502);
    assert.strictEqual(calls.length, 1);
  });
});
