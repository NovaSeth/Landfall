'use strict';
// Functional: GET /labels counts the issues per label, sorted by count and then by label; GET /sync/status shows
// the outcome of the latest sync (docs/spec.md, "GET /labels" and "GET /sync/status").
const test = require('node:test');
const assert = require('node:assert');
const { withService, pagedTracker, issue, sameTime, notFound } = require('./_svc.js');

const PAGES = [[
  issue(1, { labels: ['bug', 'ui'] }),
  issue(2, { labels: ['bug'] }),
  issue(3, { labels: ['docs', 'Backend'], state: 'closed' }),
  issue(4, { labels: ['bug', 'docs'] }),
], [
  issue(5, { labels: ['p1', 'ui', 'Backend'] }),
  issue(6, { labels: ['bug'] }),
  issue(7, { labels: [] }),
]];

test('labels with their counts, most used first', async () => {
  await withService(async ({ api }) => {
    const empty = await api.labels();
    assert.strictEqual(empty.status, 200);
    assert.deepStrictEqual(empty.json, []);
    assert.strictEqual((await api.sync()).status, 200);
    const res = await api.labels();
    assert.strictEqual(res.status, 200, res.text);
    assert.deepStrictEqual(res.json, [
      { label: 'bug', count: 4 },
      { label: 'Backend', count: 2 },
      { label: 'docs', count: 2 },
      { label: 'ui', count: 2 },
      { label: 'p1', count: 1 },
    ]);
  }, { handler: pagedTracker(PAGES) });
});

test('the status before any sync, after a good one and after a failed one', async () => {
  let failing = false;
  await withService(async ({ api, clock }) => {
    const before = await api.status();
    assert.strictEqual(before.status, 200);
    assert.deepStrictEqual({ lastRunAt: before.json?.lastRunAt, lastResult: before.json?.lastResult, cursor: before.json?.cursor }, { lastRunAt: null, lastResult: null, cursor: null });

    assert.strictEqual((await api.sync()).status, 200);
    const ok = await api.status();
    assert.strictEqual(ok.json.lastResult, 'ok');
    assert.ok(sameTime(ok.json.lastRunAt, new Date(clock.now()).toISOString()), `lastRunAt: ${ok.json.lastRunAt}`);
    assert.ok(sameTime(ok.json.cursor, issue(1).updated_at), `cursor: ${ok.json.cursor}`);

    failing = true;
    clock.t += 3_600_000;
    assert.strictEqual((await api.sync()).status, 502);
    const failed = await api.status();
    assert.strictEqual(failed.json.lastResult, 'failed');
    assert.ok(sameTime(failed.json.lastRunAt, new Date(clock.now()).toISOString()), `lastRunAt after the failed sync: ${failed.json.lastRunAt}`);
    assert.ok(sameTime(failed.json.cursor, issue(1).updated_at), 'a sync that received nothing keeps the cursor');
  }, { handler: (url) => (failing ? notFound() : pagedTracker(PAGES)(url)) });
});
