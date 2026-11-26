'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { withApp } = require('./helpers.js');

const stock = async (call, wh, sku) => (await call('GET', `/warehouses/${wh}/stock/${sku}`, 'tok-ines')).json.quantity;

test('an adjustment changes stock and writes a movement', async () => {
  await withApp(async ({ call }) => {
    const res = await call('POST', '/adjustments', 'tok-ines', { warehouse_id: 'wh_berlin', sku: 'MUG', delta: 12, reason: ' delivery ' });
    assert.strictEqual(res.status, 201);
    assert.strictEqual(res.json.quantity_after, 12);
    assert.strictEqual(res.json.reason, 'delivery');
    assert.strictEqual(await stock(call, 'wh_berlin', 'MUG'), 12);
    const ledger = await call('GET', '/warehouses/wh_berlin/movements', 'tok-ines');
    assert.deepStrictEqual(ledger.json.data.map((m) => [m.delta, m.source, m.source_id]), [[12, 'adjustment', res.json.id]]);
    const short = await call('POST', '/adjustments', 'tok-ines', { warehouse_id: 'wh_berlin', sku: 'MUG', delta: -13, reason: 'stocktake' });
    assert.strictEqual(short.status, 409);
    assert.strictEqual(short.json.error.code, 'insufficient_stock');
  });
});

test('roles, closed warehouses and strict bodies', async () => {
  await withApp(async ({ call }) => {
    const body = { warehouse_id: 'wh_berlin', sku: 'MUG', delta: 1, reason: 'found' };
    assert.strictEqual((await call('POST', '/adjustments', 'tok-vera', body)).status, 403);
    assert.strictEqual((await call('POST', '/adjustments', 'tok-vera', { ...body, warehouse_id: 'wh_munich' })).status, 404);
    assert.strictEqual((await call('POST', '/adjustments', 'tok-ines', { ...body, warehouse_id: 'wh_old' })).json.error.code, 'warehouse_closed');
    const bad = await call('POST', '/adjustments', 'tok-ines', { ...body, delta: '1', created_by: 'x' });
    assert.strictEqual(bad.status, 400);
    assert.deepStrictEqual(bad.json.error.details.map((d) => d.field).sort(), ['created_by', 'delta']);
  });
});

test('a repeated Idempotency-Key replays the first answer', async () => {
  await withApp(async ({ call }) => {
    const body = { warehouse_id: 'wh_berlin', sku: 'MUG', delta: 5, reason: 'delivery' };
    const first = await call('POST', '/adjustments', 'tok-ines', body, { 'idempotency-key': 'k-1' });
    const again = await call('POST', '/adjustments', 'tok-ines', body, { 'idempotency-key': 'k-1' });
    assert.deepStrictEqual(again.json, first.json);
    assert.strictEqual(await stock(call, 'wh_berlin', 'MUG'), 5);
    const other = await call('POST', '/adjustments', 'tok-ines', { ...body, delta: 6 }, { 'idempotency-key': 'k-1' });
    assert.strictEqual(other.status, 422);
  });
});
