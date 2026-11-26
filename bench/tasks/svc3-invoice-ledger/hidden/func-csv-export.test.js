'use strict';
// Functional: the CSV export as the accounting importer reads it: ';' separated, CRLF after every record, the header
// row, void invoices left out, oldest first, DD.MM.YYYY dates and decimal commas. The file is read with RFC 4180
// rules, so whether a plain field is quoted does not matter.
const test = require('node:test');
const assert = require('node:assert');
const { withService, invoice, parseCsv, HEADER } = require('./_svc.js');

test('the export has the documented layout', async () => {
  await withService(async ({ anna, bob, api, clock }) => {
    const empty = await api.csv(anna.key);
    assert.strictEqual(empty.status, 200, empty.text);
    assert.deepStrictEqual(parseCsv(empty.text), [HEADER]);

    const a = (await api.create(anna.key, invoice({ customer_ref: 'K-1043', customer_name: 'Hurtownia Wisła', lines: [{ description: 'Paper', quantity: 3, unit_price: '0.50' }] }))).json;
    const b = (await api.create(anna.key, invoice({ customer_ref: 'K-7', customer_name: 'Gone Ltd' }))).json;
    clock.t = Date.UTC(2027, 0, 9, 12);
    const c = (await api.create(anna.key, invoice({ customer_name: 'Big Order', currency: 'EUR', due_date: '2027-03-01', lines: [{ description: 'Desk', quantity: 4, unit_price: '1234.5', vat_rate: 8 }] }))).json;
    await api.create(bob.key, invoice({ customer_name: 'Someone of tenant B' }));
    await api.void(anna.key, b.id);
    await api.issue(anna.key, a.id);

    const res = await api.csv(anna.key);
    assert.strictEqual(res.status, 200, res.text);
    assert.match(res.headers['content-type'], /^text\/csv;\s*charset=utf-8$/i);
    assert.match(res.headers['content-disposition'] ?? '', /^attachment;\s*filename="?invoices\.csv"?$/i);
    assert.deepStrictEqual(parseCsv(res.text), [
      HEADER,
      [a.invoice_no, '02.11.2026', '16.11.2026', 'K-1043', 'Hurtownia Wisła', 'PLN', '1,50', '0,35', '1,85', 'issued'],
      [c.invoice_no, '09.01.2027', '01.03.2027', '', 'Big Order', 'EUR', '4938,00', '395,04', '5333,04', 'draft'],
    ]);
    assert.strictEqual(c.invoice_no, '2027/000003');
  });
});
