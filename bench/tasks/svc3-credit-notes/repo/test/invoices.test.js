'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { withApp } = require('./helpers.js');
const { parseAmount, formatAmount } = require('../src/lib/money.js');

test('amounts are parsed per currency and never as floats', () => {
  assert.strictEqual(parseAmount('12.50', 'EUR'), 1250);
  assert.strictEqual(parseAmount('12.5', 'EUR'), 1250);
  assert.strictEqual(parseAmount('-5', 'EUR'), -500);
  assert.strictEqual(parseAmount('1000', 'JPY'), 1000);
  assert.strictEqual(parseAmount('1.005', 'BHD'), 1005);
  for (const bad of ['12.505', '1e3', '1,00', ' 1', '', '.5', '01', 12.5]) assert.strictEqual(parseAmount(bad, 'EUR'), null, String(bad));
  assert.strictEqual(parseAmount('10.5', 'JPY'), null);
  assert.strictEqual(formatAmount(1250, 'EUR'), '12.50');
  assert.strictEqual(formatAmount(5, 'EUR'), '0.05');
  assert.strictEqual(formatAmount(1005, 'BHD'), '1.005');
});

test('an invoice is created with its totals', async () => {
  await withApp(async ({ call, keys, invoice, events }) => {
    const inv = await invoice(keys.anna, { lines: [{ description: 'Design', quantity: 3, unitAmount: '400.00' }, { description: 'Discount', quantity: 1, unitAmount: '-100.00' }] });
    assert.strictEqual(inv.total, '1100.00');
    assert.strictEqual(inv.amountDue, '1100.00');
    assert.strictEqual(inv.status, 'open');
    assert.strictEqual(inv.createdAt, '2026-11-02T09:30:00.000Z');
    assert.deepStrictEqual(events.map((e) => e.action), ['customer.created', 'invoice.created']);
    const read = await call('GET', `/invoices/${inv.id}`, { key: keys.vic });
    assert.deepStrictEqual(read.json, inv);
  });
});

test('other organisations do not see an invoice', async () => {
  await withApp(async ({ call, keys, invoice }) => {
    const inv = await invoice(keys.anna);
    assert.strictEqual((await call('GET', `/invoices/${inv.id}`, { key: keys.bob })).status, 404);
    assert.deepStrictEqual((await call('GET', '/invoices', { key: keys.bob })).json, { data: [], nextCursor: null });
  });
});

test('a viewer cannot create invoices', async () => {
  await withApp(async ({ call, keys }) => {
    const res = await call('POST', '/invoices', { key: keys.vic, body: {} });
    assert.strictEqual(res.status, 403);
    assert.strictEqual(res.json.error.code, 'forbidden');
  });
});

test('invalid invoices list every problem', async () => {
  await withApp(async ({ call, keys }) => {
    const res = await call('POST', '/invoices', { key: keys.anna, body: { currency: 'XXX', dueDate: '2026-02-30', lines: [] } });
    assert.strictEqual(res.status, 422);
    assert.deepStrictEqual(res.json.error.details.map((d) => d.field).sort(), ['currency', 'customerId', 'dueDate', 'lines']);
  });
});

test('lists page with a cursor', async () => {
  await withApp(async ({ call, keys, invoice, clock }) => {
    for (let i = 0; i < 3; i += 1) { await invoice(keys.anna); clock.advance(1000); }
    const first = await call('GET', '/invoices?limit=2', { key: keys.anna });
    assert.strictEqual(first.json.data.length, 2);
    const second = await call('GET', `/invoices?limit=2&cursor=${first.json.nextCursor}`, { key: keys.anna });
    assert.strictEqual(second.json.data.length, 1);
    assert.strictEqual(second.json.nextCursor, null);
    assert.strictEqual((await call('GET', '/invoices?limit=101', { key: keys.anna })).status, 422);
  });
});
