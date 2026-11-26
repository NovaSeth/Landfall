'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { withApp } = require('./helpers.js');

test('payments lower amountDue and settle the invoice', async () => {
  await withApp(async ({ call, keys, invoice }) => {
    const inv = await invoice(keys.anna);
    const first = await call('POST', `/invoices/${inv.id}/payments`, { key: keys.anna, body: { amount: '40.00', method: 'card' } });
    assert.strictEqual(first.status, 201);
    assert.strictEqual(first.json.amount, '40.00');
    assert.strictEqual(first.json.currency, 'EUR');
    assert.strictEqual((await call('GET', `/invoices/${inv.id}`, { key: keys.anna })).json.amountDue, '60.00');
    const over = await call('POST', `/invoices/${inv.id}/payments`, { key: keys.anna, body: { amount: '60.01', method: 'card' } });
    assert.strictEqual(over.status, 409);
    assert.strictEqual(over.json.error.code, 'amount_exceeds_due');
    await call('POST', `/invoices/${inv.id}/payments`, { key: keys.anna, body: { amount: '60', method: 'transfer' } });
    const settled = await call('GET', `/invoices/${inv.id}`, { key: keys.anna });
    assert.deepStrictEqual([settled.json.amountDue, settled.json.status], ['0.00', 'settled']);
  });
});

test('a payment needs a positive amount in the invoice currency', async () => {
  await withApp(async ({ call, keys, invoice }) => {
    const inv = await invoice(keys.anna);
    for (const amount of ['0', '-1.00', '1.001', 5]) {
      const res = await call('POST', `/invoices/${inv.id}/payments`, { key: keys.anna, body: { amount, method: 'card' } });
      assert.strictEqual(res.status, 422, String(amount));
    }
  });
});

test('a void invoice takes no payments', async () => {
  await withApp(async ({ call, keys, invoice }) => {
    const inv = await invoice(keys.anna);
    assert.strictEqual((await call('POST', `/invoices/${inv.id}/void`, { key: keys.anna })).status, 200);
    const res = await call('POST', `/invoices/${inv.id}/payments`, { key: keys.anna, body: { amount: '1.00', method: 'card' } });
    assert.strictEqual(res.status, 409);
  });
});

test('a retried payment with the same Idempotency-Key is booked once', async () => {
  await withApp(async ({ call, keys, invoice }) => {
    const inv = await invoice(keys.anna);
    const send = (amount) => call('POST', `/invoices/${inv.id}/payments`, { key: keys.anna, body: { amount, method: 'card' }, headers: { 'idempotency-key': 'retry-1' } });
    const a = await send('10.00');
    const b = await send('10.00');
    assert.deepStrictEqual(b, a);
    assert.strictEqual((await send('11.00')).status, 422);
    assert.strictEqual((await call('GET', `/invoices/${inv.id}/payments`, { key: keys.anna })).json.data.length, 1);
  });
});

test('payments of another organisation are not found', async () => {
  await withApp(async ({ call, keys, invoice }) => {
    const inv = await invoice(keys.anna);
    const pay = await call('POST', `/invoices/${inv.id}/payments`, { key: keys.anna, body: { amount: '1.00', method: 'cash' } });
    assert.strictEqual((await call('GET', `/payments/${pay.json.id}`, { key: keys.bob })).status, 404);
    assert.strictEqual((await call('POST', `/invoices/${inv.id}/payments`, { key: keys.bob, body: { amount: '1.00', method: 'cash' } })).status, 404);
  });
});
