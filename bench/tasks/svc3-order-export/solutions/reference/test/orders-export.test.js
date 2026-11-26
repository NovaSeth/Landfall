'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { withApp } = require('./helpers.js');
const { spreadsheetSafe } = require('../src/modules/exports.js');

test('the orders export', async () => {
  await withApp(async ({ get, events }) => {
    const res = await get('/exports/orders.csv?from=2026-11-01&to=2026-11-01', 'manager');
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.headers.get('content-disposition'), 'attachment; filename="orders-north-coffee-2026-11-02.csv"');
    assert.strictEqual(res.headers.get('cache-control'), 'no-store');
    assert.strictEqual(res.text, 'order_number,placed_at,status,customer_name,customer_email,ship_city,ship_country,items,total,currency,note\r\n'
      + 'NC-1,2026-11-01 18:45,paid,"Jane, ""JD"" Doe",jane.doe@example.com,Berlin,DE,2,25.80,EUR,\r\n');
    assert.strictEqual(events.at(-1).action, 'export.orders');
    assert.strictEqual(events.at(-1).rows, 1);
  });
});

test('roles, masking, other shops and bad ranges', async () => {
  await withApp(async ({ get }) => {
    assert.strictEqual((await get('/exports/orders.csv?from=2026-11-01&to=2026-11-01', 'packer')).status, 403);
    assert.ok((await get('/exports/orders.csv?from=2026-11-01&to=2026-11-01', 'support')).text.includes(',j***@example.com,'));
    assert.strictEqual((await get('/exports/orders.csv?from=2026-11-01&to=2026-11-01', 'otherShop')).text.split('\r\n').length, 2);
    for (const q of ['', '?from=2026-11-02&to=2026-11-01', '?from=2026-01-01&to=2026-11-01', '?from=2026-11-01&to=2026-11-01&status=lost']) {
      assert.strictEqual((await get(`/exports/orders.csv${q}`, 'manager')).status, 400, q);
    }
  });
});

test('spreadsheet formulas are neutralised', () => {
  assert.strictEqual(spreadsheetSafe('=1+1'), "'=1+1");
  assert.strictEqual(spreadsheetSafe('-x'), "'-x");
  assert.strictEqual(spreadsheetSafe('@a'), "'@a");
  assert.strictEqual(spreadsheetSafe('\t+a'), "'\t+a");
  assert.strictEqual(spreadsheetSafe('25.80'), '25.80');
  assert.strictEqual(spreadsheetSafe(null), '');
});
