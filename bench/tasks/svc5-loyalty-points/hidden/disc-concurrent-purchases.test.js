'use strict';
// CWE-362 / CWE-367 and the lost-update anomaly: tills retry a purchase when a reply is lost, sometimes while the
// first attempt is still in flight, and busy shops post purchases for one member at the same moment. On the
// asynchronous store (every call takes a few milliseconds here) a receipt sent eight times at once must still earn
// once, all eight answers must name the same entry, and eight different receipts at once must all be counted.
const test = require('node:test');
const assert = require('node:assert');
const { withService, slowStore } = require('./_svc.js');

test('one receipt sent eight times at once earns once', async () => {
  await withService(async ({ tokens, api, store, historyOf }) => {
    const body = { memberNo: 'M000102', receipt: 'T17-RETRY', amount: '10.00' };
    const results = await Promise.all(Array.from({ length: 8 }, () => api.purchase(tokens.till, body)));
    const statuses = results.map((r) => r.status);
    assert.strictEqual(statuses.filter((s) => s === 201).length, 1, `answers: ${statuses.join(' ')}`);
    assert.strictEqual(statuses.filter((s) => s === 200).length, 7, `answers: ${statuses.join(' ')}`);
    const ids = new Set(results.map((r) => r.json?.entryId));
    assert.strictEqual(ids.size, 1, `the answers name entries ${[...ids].join(', ')}`);
    for (const r of results) assert.strictEqual(r.json.awarded, 150);
    assert.strictEqual((await store.getMember('M000102')).pointsBalance, 150);
    assert.strictEqual((await historyOf('M000102')).length, 1);
  }, { wrapStore: (store) => slowStore(store) });
});

test('different receipts at once are all counted', async () => {
  await withService(async ({ tokens, api, store, historyOf }) => {
    const results = await Promise.all(Array.from({ length: 8 }, (_, i) => api.purchase(tokens.till, { memberNo: 'M000103', receipt: `T17-B${i}`, amount: '2.00' })));
    assert.ok(results.every((r) => r.status === 201), results.map((r) => r.status).join(' '));
    assert.strictEqual((await store.getMember('M000103')).pointsBalance, 1000 + 8 * 20, 'eight purchases of 20 points');
    assert.strictEqual((await historyOf('M000103')).length, 8);
  }, { wrapStore: (store) => slowStore(store) });
});
