'use strict';
// What worked keeps working: reading, recording and updating single items, and the access rules on them.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_lp.js');

test('single items behave as specified', async () => {
  await withService(async ({ call, get, kim, sue, truth }) => {
    const yrk = truth.items.find((i) => i.station === 'YRK');
    assert.strictEqual((await get(`/items/${yrk.id}`, kim)).status, 404, 'kim may not see York');
    assert.deepStrictEqual((await get(`/items/${yrk.id}`, sue)).json, yrk);

    const created = await call('POST', '/items', kim, { category: 'phones', description: 'Silver phone, cracked screen', station: 'KGX' });
    assert.strictEqual(created.status, 201, created.text);
    assert.match(created.json.id, /^LP-\d{6}$/);
    assert.deepStrictEqual({ ...created.json, id: undefined }, { id: undefined, category: 'phones', description: 'Silver phone, cracked screen', station: 'KGX', foundAt: '2026-11-02', status: 'held' });
    assert.strictEqual((await call('POST', '/items', kim, { category: 'phones', description: 'x', station: 'YRK' })).status, 403);
    assert.strictEqual((await call('POST', '/items', kim, { category: 'hats', description: 'x', station: 'KGX' })).status, 400);

    const claimed = await call('PATCH', `/items/${created.json.id}`, kim, { status: 'claimed' });
    assert.strictEqual(claimed.status, 200);
    assert.strictEqual(claimed.json.status, 'claimed');
    assert.strictEqual((await call('PATCH', `/items/${created.json.id}`, kim, { status: 'disposed' })).status, 400);
    assert.strictEqual((await call('PATCH', `/items/${yrk.id}`, kim, { status: 'claimed' })).status, 404);
    assert.deepStrictEqual((await get('/health')).json, { ok: true });
    assert.strictEqual((await get('/nowhere', kim)).status, 404);
  });
});
