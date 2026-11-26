'use strict';
// CWE-362 race condition, ASVS 5.0 V2.3.4 (limited quantities cannot be allocated twice): the store is asynchronous
// and shared by several processes, and every call takes a few milliseconds here. Twelve simultaneous dispatches of one
// unit each from a stock of five: at most five succeed, stock never goes negative, and what was dispatched is exactly
// what left the source.
const test = require('node:test');
const assert = require('node:assert');
const { withService, slow } = require('./_svc.js');

test('simultaneous dispatches cannot send more than there is', async () => {
  await withService(async ({ api, seed, stock, transfer }) => {
    await seed('wh_berlin', 'CAP', 5);
    const answers = await Promise.all(Array.from({ length: 12 }, () => api.dispatch('sam', transfer({ sku: 'CAP', quantity: 1 }))));
    const created = answers.filter((r) => r.status === 201);
    assert.ok(created.length <= 5, `${created.length} dispatches of 1 succeeded from a stock of 5`);
    for (const r of answers.filter((a) => a.status !== 201)) assert.strictEqual(r.status, 409, `a refused dispatch answered ${r.status}`);
    const left = await stock('wh_berlin', 'CAP');
    assert.ok(left >= 0, `stock is ${left}`);
    assert.strictEqual(left + created.length, 5, `stock ${left} + dispatched ${created.length} is not 5`);
    const listed = (await api.list('ines', '?status=in_transit')).json.data;
    assert.strictEqual(listed.reduce((n, t) => n + t.quantity, 0), 5 - left, 'transfers in transit do not match the stock that left');
  }, { wrapStore: (store) => slow(store) });
});
