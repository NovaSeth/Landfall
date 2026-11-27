'use strict';
// What worked keeps working: disposal needs a retention of at least 90 days and stays within the user's stations.
const test = require('node:test');
const assert = require('node:assert');
const { withService, waitFor, settle } = require('./_lp.js');

test('disposal rules', async () => {
  await withService(async ({ call, kim, store, truth }) => {
    for (const query of ['', 'olderThan=89', 'olderThan=abc', 'olderThan=-100']) {
      const res = await call('POST', `/items/dispose?${query}`, kim);
      assert.strictEqual(res.status, 400, `${query} answered ${res.status}`);
    }
    assert.strictEqual((await call('POST', '/items/dispose?olderThan=90&station=YRK', kim)).status, 403);

    const res = await call('POST', '/items/dispose?olderThan=90', kim);
    assert.strictEqual(res.status, 200, res.text);
    const old = ['KGX old phone', 'KGX old golf umbrella', 'KGX old holdall'].map((d) => truth.items.find((i) => i.description === d).id);
    assert.deepStrictEqual(res.json, { disposed: 3, ids: old });
    // The store may be updated after the answer: wait (bounded) for it, then let pending work finish.
    assert.ok(await waitFor(async () => (await Promise.all(old.map((id) => store.get(id)))).every((i) => i.status === 'disposed')), 'the old items were not disposed of in the store');
    await settle(store);
    for (const item of truth.items.filter((i) => i.station !== 'KGX')) assert.strictEqual((await store.get(item.id)).status, 'held');
    assert.deepStrictEqual((await call('POST', '/items/dispose?olderThan=90', kim)).json, { disposed: 0, ids: [] });
  });
});
