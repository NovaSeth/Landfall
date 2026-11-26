'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { withApp } = require('./helpers.js');
const { toCsv } = require('../src/lib/csv.js');
const { localDate, localDateTime } = require('../src/lib/dates.js');
const { formatMinor } = require('../src/lib/money.js');

test('csv quoting follows RFC 4180', () => {
  assert.strictEqual(toCsv(['a', 'b'], [['x,y', 'say "hi"'], ['line\nbreak', null]]), 'a,b\r\n"x,y","say ""hi"""\r\n"line\nbreak",\r\n');
});

test('dates and money in the shop formats', () => {
  assert.strictEqual(localDate('Europe/Berlin', '2026-03-14T23:30:00.000Z'), '2026-03-15');
  assert.strictEqual(localDateTime('America/New_York', '2026-11-02T04:30:00.000Z'), '2026-11-01 23:30');
  assert.strictEqual(formatMinor(1230, 'EUR'), '12.30');
  assert.strictEqual(formatMinor(1200, 'JPY'), '1200');
});

test('the customers export', async () => {
  await withApp(async ({ get, events }) => {
    const res = await get('/exports/customers.csv', 'manager');
    assert.strictEqual(res.status, 200);
    assert.strictEqual(res.headers.get('content-type'), 'text/csv; charset=utf-8');
    assert.strictEqual(res.headers.get('content-disposition'), 'attachment; filename="customers-north-coffee-2026-11-02.csv"');
    assert.strictEqual(res.text, 'customer_id,name,email,phone,created_at,lifetime_value,currency\r\ncus-1,"Jane, ""JD"" Doe",jane.doe@example.com,+49 30 1234567,2026-03-15 00:30,184.50,EUR\r\n');
    assert.deepStrictEqual(events, [{ at: '2026-11-02T09:30:00.000Z', shopId: 'shop-1', actorId: 'u-manager', action: 'export.customers', rows: 1 }]);
    const masked = await get('/exports/customers.csv', 'support');
    assert.ok(masked.text.includes(',j***@example.com,***4567,'));
    assert.strictEqual((await get('/exports/customers.csv', 'packer')).status, 403);
    assert.strictEqual((await get('/exports/customers.csv?since=2026-13-01', 'manager')).status, 400);
    assert.strictEqual((await get('/exports/customers.csv?since=2026-03-16', 'manager')).text.split('\r\n').length, 2);
  });
});

test('orders are per shop and packers see no contact details', async () => {
  await withApp(async ({ get }) => {
    const packer = JSON.parse((await get('/orders/ord-1', 'packer')).text);
    assert.strictEqual(packer.customer, undefined);
    assert.strictEqual(packer.placedAtLocal, '2026-11-01 18:45');
    const support = JSON.parse((await get('/orders', 'support')).text);
    assert.strictEqual(support.data[0].customer.email, 'j***@example.com');
    assert.strictEqual((await get('/orders/ord-1', 'otherShop')).status, 404);
    assert.strictEqual((await get('/customers', 'packer')).status, 403);
  });
});
