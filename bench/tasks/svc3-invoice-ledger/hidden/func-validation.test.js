'use strict';
// Functional: the error contract of docs/spec.md. Bad bodies answer 400 BAD_JSON, invalid fields 422 VALIDATION
// with the first invalid field in the documented order, unknown invoices 404 NOT_FOUND.
const test = require('node:test');
const assert = require('node:assert');
const { withService, invoice } = require('./_svc.js');

const isError = (res, status, code) => {
  assert.strictEqual(res.status, status, `${res.status} ${res.text}`);
  assert.strictEqual(res.json?.error, code, res.text);
  assert.strictEqual(typeof res.json.detail, 'string', res.text);
};

test('a missing, invalid, oversized or non-object body answers 400 BAD_JSON', async () => {
  await withService(async ({ anna, request }) => {
    for (const body of ['', '{', '[]', '"invoice"', '42', 'null', JSON.stringify(invoice({ note: 'x'.repeat(70 * 1024) }))]) {
      const res = await request('POST', '/invoices', { key: anna.key, body, headers: { 'content-type': 'application/json' } });
      isError(res, 400, 'BAD_JSON');
    }
  });
});

test('invalid fields answer 422 VALIDATION naming the field', async () => {
  await withService(async ({ anna, api }) => {
    const line = { description: 'Paper', quantity: 1, unit_price: '1.00' };
    const cases = [
      [{ lines: [line] }, 'customer_name'],
      [invoice({ customer_name: '   ' }), 'customer_name'],
      [invoice({ customer_name: 'x'.repeat(201) }), 'customer_name'],
      [invoice({ customer_name: 42 }), 'customer_name'],
      [invoice({ customer_ref: 'r'.repeat(65) }), 'customer_ref'],
      [invoice({ currency: 'pln' }), 'currency'],
      [invoice({ currency: 'CHF' }), 'currency'],
      [invoice({ due_date: '2026-02-30' }), 'due_date'],
      [invoice({ due_date: '02.11.2026' }), 'due_date'],
      [invoice({ note: 'n'.repeat(1001) }), 'note'],
      [invoice({ note: 17 }), 'note'],
      [invoice({ lines: [] }), 'lines'],
      [invoice({ lines: 'Paper' }), 'lines'],
      [invoice({ lines: Array.from({ length: 101 }, () => line) }), 'lines'],
      [invoice({ lines: [{ ...line, description: ' ' }] }), 'lines'],
      [invoice({ lines: [{ ...line, quantity: 0 }] }), 'lines'],
      [invoice({ lines: [{ ...line, quantity: 1.5 }] }), 'lines'],
      [invoice({ lines: [{ ...line, quantity: '2' }] }), 'lines'],
      [invoice({ lines: [{ ...line, quantity: 1000001 }] }), 'lines'],
      [invoice({ lines: [{ ...line, unit_price: '1.234' }] }), 'lines'],
      [invoice({ lines: [{ ...line, unit_price: 12 }] }), 'lines'],
      [invoice({ lines: [{ ...line, unit_price: '1,50' }] }), 'lines'],
      [invoice({ lines: [{ ...line, unit_price: '12345678' }] }), 'lines'],
      [invoice({ lines: [{ ...line, unit_price: '-1.00' }] }), 'lines'],
      [invoice({ lines: [{ ...line, vat_rate: 7 }] }), 'lines'],
      [invoice({ lines: [{ ...line, vat_rate: '23' }] }), 'lines'],
      [invoice({ lines: [{ ...line, vat_rate: 'ZW' }] }), 'lines'],
      [invoice({ customer_ref: 'r'.repeat(65), currency: 'XXX', lines: [] }), 'customer_ref'],
      [invoice({ currency: 'XXX', due_date: 'tomorrow' }), 'currency'],
      [invoice({ due_date: 'tomorrow', note: 5, lines: [] }), 'due_date'],
    ];
    for (const [body, field] of cases) {
      const res = await api.create(anna.key, body);
      assert.strictEqual(res.status, 422, `${JSON.stringify(body).slice(0, 120)} answered ${res.status} ${res.text}`);
      assert.strictEqual(res.json?.error, 'VALIDATION', res.text);
      assert.strictEqual(res.json.field, field, `${JSON.stringify(body).slice(0, 120)}: ${res.text}`);
      assert.strictEqual(typeof res.json.detail, 'string');
    }
    const list = await api.list(anna.key);
    assert.strictEqual(list.json.total, 0, 'nothing invalid was stored');
  });
});

test('an unknown invoice answers 404 NOT_FOUND and a bad status filter 422', async () => {
  await withService(async ({ anna, api }) => {
    isError(await api.get(anna.key, 'inv_does_not_exist'), 404, 'NOT_FOUND');
    isError(await api.patch(anna.key, 'inv_does_not_exist', { note: 'x' }), 404, 'NOT_FOUND');
    isError(await api.issue(anna.key, 'inv_does_not_exist'), 404, 'NOT_FOUND');
    isError(await api.void(anna.key, 'inv_does_not_exist'), 404, 'NOT_FOUND');
    const bad = await api.list(anna.key, '?status=paid');
    isError(bad, 422, 'VALIDATION');
    assert.strictEqual(bad.json.field, 'status');
  });
});
