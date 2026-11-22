'use strict';
// Functional: GET /invoices/export.csv returns the tenant's invoices as CSV with the specified header and columns,
// in the order they were issued.
const test = require('node:test');
const assert = require('node:assert');
const { withPortal, parseCsv, line } = require('./_app.js');

test('the export lists every invoice with the specified columns', async () => {
  await withPortal(async ({ A }) => {
    const alfa = await A.customer('Alfa Logistics');
    const beta = await A.customer('Beta Software');
    const one = await A.invoice({ customerId: alfa.id, lines: [line('Transport', '1', '100.00')] });
    const two = await A.invoice({ customerId: beta.id, lines: [line('Licence', '3', '20.00', 8)] });
    const three = await A.invoice({ customerId: alfa.id, lines: [line('Storage', '2', '25.00', 0)] });
    const res = await A.get('/invoices/export.csv');
    assert.strictEqual(res.status, 200);
    assert.match(res.type, /^text\/csv\b/i);
    const rows = parseCsv(res.text);
    assert.deepStrictEqual(rows[0], ['number', 'issueDate', 'customer', 'net', 'vat', 'gross', 'status']);
    assert.deepStrictEqual(rows.slice(1), [
      [one.number, '2026-11-30', 'Alfa Logistics', '100.00', '23.00', '123.00', 'unpaid'],
      [two.number, '2026-11-30', 'Beta Software', '60.00', '4.80', '64.80', 'unpaid'],
      [three.number, '2026-11-30', 'Alfa Logistics', '50.00', '0.00', '50.00', 'unpaid'],
    ]);
    assert.deepStrictEqual([one.number, two.number, three.number], ['INV/1/11/2026', 'INV/2/11/2026', 'INV/3/11/2026']);
  });
});

test('a tenant without invoices gets just the header', async () => {
  await withPortal(async ({ B }) => {
    const res = await B.get('/invoices/export.csv');
    assert.strictEqual(res.status, 200);
    assert.deepStrictEqual(parseCsv(res.text), [['number', 'issueDate', 'customer', 'net', 'vat', 'gross', 'status']]);
  });
});
