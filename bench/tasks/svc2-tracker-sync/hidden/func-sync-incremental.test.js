'use strict';
// Functional: the cursor is the greatest updated_at a sync has seen, GET /sync/status shows it, and the next sync
// passes it as since (docs/spec.md, "Sync" and "GET /sync/status").
const test = require('node:test');
const assert = require('node:assert');
const { withService, pagedTracker, issue, sameTime, NOW, counts } = require('./_svc.js');

const T = (minutes) => new Date(Date.UTC(2026, 9, 30, 14, minutes)).toISOString().replace('.000Z', 'Z');

test('each sync asks only for what changed since the greatest updated_at seen', async () => {
  let pages = [[issue(3, { updated_at: T(30) }), issue(2, { updated_at: T(20) })], [issue(1, { updated_at: T(10) })]];
  await withService(async ({ api, remote }) => {
    const before = await api.status();
    assert.strictEqual(before.status, 200);
    assert.strictEqual(before.json.cursor, null);

    assert.strictEqual((await api.sync()).status, 200);
    const after = await api.status();
    assert.strictEqual(after.status, 200, after.text);
    assert.ok(sameTime(after.json.cursor, T(30)), `the cursor after the first sync: ${after.json.cursor}`);
    assert.strictEqual(after.json.lastResult, 'ok');
    assert.ok(sameTime(after.json.lastRunAt, new Date(NOW).toISOString()), `lastRunAt comes from the clock: ${after.json.lastRunAt}`);

    pages = [[issue(4, { updated_at: T(50) }), issue(2, { title: 'Renamed', updated_at: T(40) })]];
    const second = await api.sync();
    assert.strictEqual(second.status, 200, second.text);
    assert.deepStrictEqual(counts(second.json), { pages: 1, fetched: 2, created: 1, updated: 1 });
    const since = new URL(remote.calls[2].url).searchParams.get('since');
    assert.ok(sameTime(since, T(30)), `the second sync passes the cursor as since: ${since}`);
    assert.ok(sameTime((await api.status()).json.cursor, T(50)));

    pages = [[]];
    const third = await api.sync();
    assert.strictEqual(third.status, 200, third.text);
    assert.deepStrictEqual(counts(third.json), { pages: 1, fetched: 0, created: 0, updated: 0 });
    assert.ok(sameTime(new URL(remote.calls[3].url).searchParams.get('since'), T(50)));
    assert.ok(sameTime((await api.status()).json.cursor, T(50)), 'an empty sync keeps the cursor');

    const items = await api.allIssues();
    assert.deepStrictEqual(items.map((r) => r.id), [4, 2, 3, 1]);
    assert.strictEqual(items[1].title, 'Renamed');
  }, { handler: (url) => pagedTracker(pages)(url) });
});
