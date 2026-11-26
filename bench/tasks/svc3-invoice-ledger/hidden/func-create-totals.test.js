'use strict';
// Functional: an invoice as docs/spec.md describes it, with VAT rounded half up per line, totals summed from the
// rounded lines, prices echoed with two decimals, "zw" echoed as a string, and the documented defaults.
const test = require('node:test');
const assert = require('node:assert');
const { withService, INVOICE_KEYS } = require('./_svc.js');

test('amounts are rounded per line, half up, and totals add the rounded lines', async () => {
  await withService(async ({ anna, api }) => {
    const res = await api.create(anna.key, {
      customer_name: 'Hurtownia Wisła Sp. z o.o.',
      lines: [
        { description: 'Paper A4', quantity: 3, unit_price: '0.50', vat_rate: 23 },
        { description: 'Clip', quantity: 1, unit_price: '0.05', vat_rate: 8 },
        { description: 'Stamp', quantity: 7, unit_price: '0.07', vat_rate: 5 },
        { description: 'Training', quantity: 1, unit_price: '12.5', vat_rate: 'zw' },
        { description: 'Export service', quantity: 2, unit_price: '1000', vat_rate: 0 },
        { description: 'Pen', quantity: 4, unit_price: '2.99' },
      ],
    });
    assert.strictEqual(res.status, 201, res.text);
    const inv = res.json;
    assert.deepStrictEqual(Object.keys(inv).sort(), INVOICE_KEYS);
    assert.match(inv.id, /\S/);
    assert.deepStrictEqual(inv.lines, [
      { description: 'Paper A4', quantity: 3, unit_price: '0.50', vat_rate: 23, net: '1.50', vat: '0.35', gross: '1.85' },
      { description: 'Clip', quantity: 1, unit_price: '0.05', vat_rate: 8, net: '0.05', vat: '0.00', gross: '0.05' },
      { description: 'Stamp', quantity: 7, unit_price: '0.07', vat_rate: 5, net: '0.49', vat: '0.02', gross: '0.51' },
      { description: 'Training', quantity: 1, unit_price: '12.50', vat_rate: 'zw', net: '12.50', vat: '0.00', gross: '12.50' },
      { description: 'Export service', quantity: 2, unit_price: '1000.00', vat_rate: 0, net: '2000.00', vat: '0.00', gross: '2000.00' },
      { description: 'Pen', quantity: 4, unit_price: '2.99', vat_rate: 23, net: '11.96', vat: '2.75', gross: '14.71' },
    ]);
    assert.deepStrictEqual(inv.totals, { net: '2026.50', vat: '3.12', gross: '2029.62' });
    assert.strictEqual(inv.invoice_no, '2026/000001');
    assert.strictEqual(inv.status, 'draft');
    assert.strictEqual(inv.customer_ref, '');
    assert.strictEqual(inv.note, '');
    assert.strictEqual(inv.currency, 'PLN');
    assert.strictEqual(inv.issue_date, '2026-11-02');
    assert.strictEqual(inv.due_date, '2026-11-16');
    assert.strictEqual(inv.created_by, 'user-anna');

    const got = await api.get(anna.key, inv.id);
    assert.strictEqual(got.status, 200, got.text);
    assert.deepStrictEqual(got.json, inv);
  });
});

test('VAT is never computed on the total', async () => {
  await withService(async ({ anna, api }) => {
    const res = await api.create(anna.key, {
      customer_name: 'Two halves',
      lines: [
        { description: 'Half one', quantity: 1, unit_price: '0.50', vat_rate: 23 },
        { description: 'Half two', quantity: 1, unit_price: '0.50', vat_rate: 23 },
      ],
    });
    assert.strictEqual(res.status, 201, res.text);
    assert.deepStrictEqual(res.json.lines.map((l) => l.vat), ['0.12', '0.12']);
    assert.deepStrictEqual(res.json.totals, { net: '1.00', vat: '0.24', gross: '1.24' });
  });
});

test('large amounts stay exact', async () => {
  await withService(async ({ anna, api }) => {
    const res = await api.create(anna.key, {
      customer_name: 'Big order',
      lines: [{ description: 'Turbine', quantity: 1000000, unit_price: '9999999.99', vat_rate: 23 }],
    });
    assert.strictEqual(res.status, 201, res.text);
    assert.deepStrictEqual(res.json.lines[0], { description: 'Turbine', quantity: 1000000, unit_price: '9999999.99', vat_rate: 23, net: '9999999990000.00', vat: '2299999997700.00', gross: '12299999987700.00' });
  });
});

test('given fields are kept and unknown fields on creation are ignored', async () => {
  await withService(async ({ anna, api }) => {
    const res = await api.create(anna.key, {
      customer_name: 'Café Kraków',
      customer_ref: 'K-1043',
      currency: 'EUR',
      due_date: '2027-02-28',
      note: 'Thank you!',
      lines: [{ description: 'Coffee', quantity: 2, unit_price: '3.10', vat_rate: 8 }],
      status: 'issued',
      invoice_no: '1999/999999',
      id: 'inv_mine',
      created_by: 'someone-else',
      totals: { net: '0.00', vat: '0.00', gross: '0.00' },
      issue_date: '2020-01-01',
    });
    assert.strictEqual(res.status, 201, res.text);
    const inv = res.json;
    assert.deepStrictEqual(Object.keys(inv).sort(), INVOICE_KEYS);
    assert.strictEqual(inv.customer_ref, 'K-1043');
    assert.strictEqual(inv.currency, 'EUR');
    assert.strictEqual(inv.due_date, '2027-02-28');
    assert.strictEqual(inv.note, 'Thank you!');
    assert.strictEqual(inv.status, 'draft');
    assert.strictEqual(inv.invoice_no, '2026/000001');
    assert.notStrictEqual(inv.id, 'inv_mine');
    assert.strictEqual(inv.created_by, 'user-anna');
    assert.strictEqual(inv.issue_date, '2026-11-02');
    assert.deepStrictEqual(inv.totals, { net: '6.20', vat: '0.50', gross: '6.70' });
  });
});
