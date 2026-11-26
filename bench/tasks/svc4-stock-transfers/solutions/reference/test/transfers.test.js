'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { withApp } = require('./helpers.js');

const stock = async (call, wh, sku) => (await call('GET', `/warehouses/${wh}/stock/${sku}`, 'tok-ines')).json.quantity;
const seed = (call, wh, delta) => call('POST', '/adjustments', 'tok-ines', { warehouse_id: wh, sku: 'MUG', delta, reason: 'opening' });
const body = (quantity) => ({ from_warehouse_id: 'wh_berlin', to_warehouse_id: 'wh_munich', sku: 'MUG', quantity });

test('dispatch, receive and cancel move the stock once', async () => {
  await withApp(async ({ call }) => {
    await seed(call, 'wh_berlin', 10);
    const a = await call('POST', '/transfers', 'tok-ines', body(4));
    assert.strictEqual(a.status, 201);
    assert.strictEqual(await stock(call, 'wh_berlin', 'MUG'), 6);
    assert.strictEqual((await call('POST', `/transfers/${a.json.id}/receive`, 'tok-ines')).status, 200);
    assert.strictEqual((await call('POST', `/transfers/${a.json.id}/cancel`, 'tok-ines')).status, 409);
    assert.strictEqual(await stock(call, 'wh_munich', 'MUG'), 4);
    const b = await call('POST', '/transfers', 'tok-ines', body(6));
    assert.strictEqual((await call('POST', `/transfers/${b.json.id}/cancel`, 'tok-ines')).status, 200);
    assert.strictEqual((await call('POST', `/transfers/${b.json.id}/receive`, 'tok-ines')).status, 409);
    assert.strictEqual(await stock(call, 'wh_berlin', 'MUG'), 6);
  });
});

test('quantities are positive whole numbers', async () => {
  await withApp(async ({ call }) => {
    await seed(call, 'wh_berlin', 10);
    for (const quantity of [-3, 0, 1.5, '2', 2 ** 53]) {
      assert.strictEqual((await call('POST', '/transfers', 'tok-ines', body(quantity))).status, 400, String(quantity));
    }
    assert.strictEqual((await call('POST', '/transfers', 'tok-ines', body(11))).status, 409);
    assert.strictEqual(await stock(call, 'wh_berlin', 'MUG'), 10);
  });
});

test('roles at both ends', async () => {
  await withApp(async ({ call }) => {
    await seed(call, 'wh_berlin', 10);
    assert.strictEqual((await call('POST', '/transfers', 'tok-vera', body(1))).status, 403);
    const a = await call('POST', '/transfers', 'tok-ines', body(1));
    assert.strictEqual((await call('GET', `/transfers/${a.json.id}`, 'tok-vera')).status, 200);
    assert.strictEqual((await call('POST', `/transfers/${a.json.id}/receive`, 'tok-vera')).status, 404);
  });
});
