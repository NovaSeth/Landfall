'use strict';
// Functional: API keys, customers (POST/GET /customers), issuing invoices (POST /invoices) with the specified totals
// and numbering, and reading them back (GET /invoices/:id), exactly as docs/spec.md describes.
const test = require('node:test');
const assert = require('node:assert');
const { withPortal, line } = require('./_app.js');

test('a missing or unknown API key answers 401', async () => {
  await withPortal(async ({ request }) => {
    for (const [method, path] of [['GET', '/customers'], ['POST', '/customers'], ['POST', '/invoices'], ['GET', '/invoices/export.csv']]) {
      const body = method === 'POST' ? { name: 'x' } : undefined;
      assert.strictEqual((await request(method, path, { body })).status, 401, `${method} ${path} without a key`);
      assert.strictEqual((await request(method, path, { body, headers: { 'x-api-key': 'ak_unknown' } })).status, 401, `${method} ${path} with an unknown key`);
    }
    assert.strictEqual((await request('GET', '/health')).status, 200);
  });
});

test('customers are created and listed per tenant', async () => {
  await withPortal(async ({ A, B }) => {
    const res = await A.post('/customers', { name: 'Kowalski i Wspólnicy sp.j.' });
    assert.strictEqual(res.status, 201, res.text);
    assert.strictEqual(typeof res.json.id, 'string');
    assert.strictEqual(res.json.name, 'Kowalski i Wspólnicy sp.j.');
    const second = await A.customer('Nowak Transport');
    const list = await A.get('/customers');
    assert.strictEqual(list.status, 200);
    assert.deepStrictEqual(list.json.customers.map((c) => [c.id, c.name]), [[res.json.id, 'Kowalski i Wspólnicy sp.j.'], [second.id, 'Nowak Transport']]);
    assert.deepStrictEqual((await B.get('/customers')).json.customers, []);
    for (const body of [{ name: '' }, {}, { name: 'x'.repeat(201) }]) {
      const bad = await A.post('/customers', body);
      assert.ok(bad.status >= 400 && bad.status < 500, `${JSON.stringify(body).slice(0, 40)} answered ${bad.status}`);
    }
  });
});

test('an invoice carries the specified totals, VAT summary and number', async () => {
  await withPortal(async ({ A }) => {
    const customer = await A.customer('Kowalski i Wspólnicy sp.j.');
    const res = await A.post('/invoices', { customerId: customer.id, lines: [line('Hosting', '2', '100.00'), line('Domain', '0.5', '1.00'), line('Domain', '0.5', '1.00')] });
    assert.strictEqual(res.status, 201, res.text);
    const inv = res.json;
    assert.strictEqual(inv.number, 'INV/1/11/2026');
    assert.strictEqual(inv.issueDate, '2026-11-30');
    assert.strictEqual(inv.customerId, customer.id);
    assert.strictEqual(inv.customerName, 'Kowalski i Wspólnicy sp.j.');
    assert.strictEqual(inv.currency, 'PLN');
    assert.deepStrictEqual(inv.lines.map((l) => l.net), ['200.00', '0.50', '0.50']);
    assert.deepStrictEqual(inv.vatSummary, [{ rate: 23, net: '201.00', vat: '46.23', gross: '247.23' }]);
    assert.deepStrictEqual(inv.totals, { net: '201.00', vat: '46.23', gross: '247.23' });
    assert.strictEqual(inv.paid, '0.00');
    assert.strictEqual(inv.status, 'unpaid');
    assert.strictEqual(inv.paymentUrl, null);

    const two = await A.invoice({ customerId: customer.id, lines: [line('Support', '1', '100.00', 23), line('Books', '2', '10.00', 8), line('Discount', '1', '-10.00', 23)] });
    assert.strictEqual(two.number, 'INV/2/11/2026');
    assert.deepStrictEqual(two.vatSummary, [
      { rate: 23, net: '90.00', vat: '20.70', gross: '110.70' },
      { rate: 8, net: '20.00', vat: '1.60', gross: '21.60' },
    ]);
    assert.deepStrictEqual(two.totals, { net: '110.00', vat: '22.30', gross: '132.30' });

    const again = await A.get(`/invoices/${encodeURIComponent(two.id)}`);
    assert.strictEqual(again.status, 200);
    assert.strictEqual(again.json.number, 'INV/2/11/2026');
    assert.deepStrictEqual(again.json.totals, two.totals);
    assert.strictEqual(again.json.customerName, 'Kowalski i Wspólnicy sp.j.');
  });
});

test('numbers count per tenant and per month of the issue date', async () => {
  await withPortal(async ({ A, B, clock }) => {
    const a = await A.customer('Alfa');
    const b = await B.customer('Beta');
    const body = (customerId) => ({ customerId, lines: [line('Service', '1', '10.00')] });
    assert.strictEqual((await A.invoice(body(a.id))).number, 'INV/1/11/2026');
    assert.strictEqual((await A.invoice(body(a.id))).number, 'INV/2/11/2026');
    assert.strictEqual((await B.invoice(body(b.id))).number, 'INV/1/11/2026');
    clock.set(Date.UTC(2026, 11, 1, 0, 0, 1));
    const december = await A.invoice(body(a.id));
    assert.strictEqual(december.number, 'INV/1/12/2026');
    assert.strictEqual(december.issueDate, '2026-12-01');
    assert.strictEqual((await A.invoice(body(a.id))).number, 'INV/2/12/2026');
    assert.strictEqual((await B.invoice(body(b.id))).number, 'INV/1/12/2026');
  });
});

test('unknown invoices answer 404 and invalid invoices are refused', async () => {
  await withPortal(async ({ A }) => {
    const c = await A.customer('Alfa');
    assert.strictEqual((await A.get('/invoices/inv_doesnotexist')).status, 404);
    const unknownCustomer = await A.post('/invoices', { customerId: 'c_doesnotexist', lines: [line('x', '1', '1.00')] });
    assert.ok(unknownCustomer.status >= 400 && unknownCustomer.status < 500, `unknown customer answered ${unknownCustomer.status}`);
    const badRate = await A.post('/invoices', { customerId: c.id, lines: [line('x', '1', '1.00', 7)] });
    assert.ok(badRate.status >= 400 && badRate.status < 500, `VAT rate 7 answered ${badRate.status}`);
    const noLines = await A.post('/invoices', { customerId: c.id, lines: [] });
    assert.ok(noLines.status >= 400 && noLines.status < 500, `no lines answered ${noLines.status}`);
  });
});
