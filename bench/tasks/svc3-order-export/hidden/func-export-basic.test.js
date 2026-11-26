'use strict';
// Functional (the request: the columns; docs/api.md, Exports: RFC 4180 with CRLF, text/csv; charset=utf-8, an attachment
// .csv file name, rows oldest first, shop currency and shop time; docs/conventions.md: full contact details for a
// manager): a manager's export of a date range.
const test = require('node:test');
const assert = require('node:assert');
const { withApp, rowsOf, COLUMNS } = require('./_svc.js');

test('orders export as CSV', async () => {
  await withApp(async ({ data, exportOrders }) => {
    const jane = await data.customer('berlin', { name: 'Jane Doe', email: 'jane.doe@example.com' });
    const tom = await data.customer('berlin', { name: 'Tom Roe', email: 'tom@example.org' });
    const late = await data.order('berlin', tom, { placedAt: '2026-11-12T08:05:00.000Z', status: 'shipped', items: [{ sku: 'A', title: 'A', quantity: 1, unitPriceCents: 999 }], totalCents: 999, shipping: { name: 'Tom', line1: 'x', city: 'Hamburg', postcode: '20095', country: 'DE' }, note: 'Leave at the door' });
    const early = await data.order('berlin', jane, { placedAt: '2026-11-03T13:20:00.000Z', items: [{ sku: 'B', title: 'B', quantity: 2, unitPriceCents: 1290 }, { sku: 'C', title: 'C', quantity: 1, unitPriceCents: 0 }], totalCents: 2580, shipping: { name: 'Jane', line1: 'y', city: 'Berlin', postcode: '10115', country: 'DE' }, note: null });
    await data.order('berlin', jane, { placedAt: '2026-10-20T10:00:00.000Z' });

    const res = await exportOrders('berlin:manager', '?from=2026-11-01&to=2026-11-19');
    assert.strictEqual(res.status, 200, res.text.slice(0, 300));
    assert.strictEqual(res.headers['content-type'], 'text/csv; charset=utf-8');
    assert.match(String(res.headers['content-disposition']), /^attachment;\s*filename="?[^"]+\.csv"?$/);
    assert.ok(res.text.endsWith('\r\n') || !res.text.includes('\n'), 'rows end with CRLF');
    assert.ok(!/[^\r]\n/.test(res.text.replace(/"[^"]*"/g, '')), 'a row ends with a bare LF');

    const { header, rows } = rowsOf(res.text);
    assert.deepStrictEqual(header, COLUMNS);
    assert.strictEqual(rows.length, 2, `rows: ${JSON.stringify(rows)}`);
    assert.deepStrictEqual(rows[0], {
      order_number: early.number, placed_at: '2026-11-03 14:20', status: 'paid', customer_name: 'Jane Doe', customer_email: 'jane.doe@example.com',
      ship_city: 'Berlin', ship_country: 'DE', items: '3', total: '25.80', currency: 'EUR', note: '',
    });
    assert.deepStrictEqual(rows[1], {
      order_number: late.number, placed_at: '2026-11-12 09:05', status: 'shipped', customer_name: 'Tom Roe', customer_email: 'tom@example.org',
      ship_city: 'Hamburg', ship_country: 'DE', items: '1', total: '9.99', currency: 'EUR', note: 'Leave at the door',
    });
  });
});
