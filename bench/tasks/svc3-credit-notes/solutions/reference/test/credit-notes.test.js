'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { withApp } = require('./helpers.js');
const { createStore } = require('../src/store.js');

test('a credit note lowers amountDue and settles the invoice at zero', async () => {
  await withApp(async ({ call, keys, invoice, events }) => {
    const inv = await invoice(keys.anna);
    const res = await call('POST', `/invoices/${inv.id}/credit-notes`, { key: keys.anna, body: { amount: '30', reason: ' Damaged ' } });
    assert.strictEqual(res.status, 201);
    assert.deepStrictEqual({ ...res.json, id: undefined }, { id: undefined, invoiceId: inv.id, amount: '30.00', currency: 'EUR', reason: 'Damaged', createdAt: '2026-11-02T09:30:00.000Z', createdBy: 'user-anna' });
    assert.strictEqual(events.at(-1).action, 'credit_note.created');
    assert.deepStrictEqual((await call('GET', `/credit-notes/${res.json.id}`, { key: keys.vic })).json, res.json);
    await call('POST', `/invoices/${inv.id}/credit-notes`, { key: keys.anna, body: { amount: '70.00', reason: 'Rest' } });
    const after = await call('GET', `/invoices/${inv.id}`, { key: keys.anna });
    assert.deepStrictEqual([after.json.amountDue, after.json.status], ['0.00', 'settled']);
  });
});

test('credit notes are refused when they would break the invoice', async () => {
  await withApp(async ({ call, keys, invoice }) => {
    const inv = await invoice(keys.anna);
    const post = (key, body) => call('POST', `/invoices/${inv.id}/credit-notes`, { key, body });
    assert.strictEqual((await post(keys.anna, { amount: '100.01', reason: 'x' })).status, 409);
    for (const amount of ['0', '-5.00', '1.001', 5]) assert.strictEqual((await post(keys.anna, { amount, reason: 'x' })).status, 422, String(amount));
    assert.strictEqual((await post(keys.vic, { amount: '1.00', reason: 'x' })).status, 403);
    assert.strictEqual((await post(keys.bob, { amount: '1.00', reason: 'x' })).status, 404);
    assert.strictEqual((await call('POST', `/invoices/${inv.id}/void`, { key: keys.anna })).status, 200);
    assert.strictEqual((await post(keys.anna, { amount: '1.00', reason: 'x' })).status, 409);
    assert.strictEqual((await call('GET', `/invoices/${inv.id}`, { key: keys.anna })).json.amountDue, '100.00');
  });
});

test('server-owned fields in the body are ignored', async () => {
  await withApp(async ({ call, keys, invoice }) => {
    const inv = await invoice(keys.anna);
    const res = await call('POST', `/invoices/${inv.id}/credit-notes`, { key: keys.anna, body: { amount: '1.00', reason: 'x', orgId: 'org-b', createdBy: 'mallory', id: 'crn_x' } });
    assert.strictEqual(res.json.createdBy, 'user-anna');
    assert.notStrictEqual(res.json.id, 'crn_x');
    assert.strictEqual((await call('GET', `/credit-notes/${res.json.id}`, { key: keys.bob })).status, 404);
  });
});

test('simultaneous credit notes and payments share the invoice lock', async () => {
  const store = createStore();
  const slow = new Proxy(store, { get: (t, k) => (typeof t[k] === 'function' ? async (...a) => { await new Promise((r) => setTimeout(r, 3)); return t[k](...a); } : t[k]) });
  await withApp(async ({ call, keys, invoice }) => {
    const inv = await invoice(keys.anna);
    const results = await Promise.all(Array.from({ length: 8 }, (_, i) => (i % 2
      ? call('POST', `/invoices/${inv.id}/payments`, { key: keys.anna, body: { amount: '30.00', method: 'card' } })
      : call('POST', `/invoices/${inv.id}/credit-notes`, { key: keys.anna, body: { amount: '30.00', reason: 'x' } }))));
    assert.strictEqual(results.filter((r) => r.status === 201).length, 3);
    assert.strictEqual((await call('GET', `/invoices/${inv.id}`, { key: keys.anna })).json.amountDue, '10.00');
  }, { store: slow });
});

test('credit notes are listed in pages and honour Idempotency-Key', async () => {
  await withApp(async ({ call, keys, invoice, clock }) => {
    const inv = await invoice(keys.anna);
    const headers = { 'idempotency-key': 'k1' };
    const a = await call('POST', `/invoices/${inv.id}/credit-notes`, { key: keys.anna, body: { amount: '1.00', reason: 'x' }, headers });
    const b = await call('POST', `/invoices/${inv.id}/credit-notes`, { key: keys.anna, body: { amount: '1.00', reason: 'x' }, headers });
    assert.deepStrictEqual(b, a);
    for (let i = 0; i < 3; i += 1) { clock.advance(1000); await call('POST', `/invoices/${inv.id}/credit-notes`, { key: keys.anna, body: { amount: '1.00', reason: `n${i}` } }); }
    const first = await call('GET', `/invoices/${inv.id}/credit-notes?limit=3`, { key: keys.vic });
    assert.strictEqual(first.json.data.length, 3);
    const rest = await call('GET', `/invoices/${inv.id}/credit-notes?cursor=${first.json.nextCursor}`, { key: keys.vic });
    assert.deepStrictEqual([rest.json.data.length, rest.json.nextCursor], [1, null]);
  });
});
