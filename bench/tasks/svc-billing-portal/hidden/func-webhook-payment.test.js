'use strict';
// Functional: POST /webhooks/payments with a correctly signed payment.succeeded event adds the amount to the
// invoice's "paid" and marks it paid once the gross total is reached; a wrong signature changes nothing.
const test = require('node:test');
const assert = require('node:assert');
const { withPortal, parseCsv, line, rand } = require('./_app.js');

test('signed payment events record payments and mark the invoice paid', async () => {
  await withPortal(async ({ A, signedWebhook }) => {
    const c = await A.customer('Gamma Studio');
    const inv = await A.invoice({ customerId: c.id, lines: [line('Design', '2', '100.00')] });
    assert.strictEqual(inv.totals.gross, '246.00');
    const event = (amount) => ({ id: `evt_${rand(8)}`, type: 'payment.succeeded', invoiceId: inv.id, amount, currency: 'PLN' });

    const first = await signedWebhook(event('100.00'));
    assert.ok(first.status >= 200 && first.status < 300, `webhook answered ${first.status}: ${first.text}`);
    let now = (await A.get(`/invoices/${encodeURIComponent(inv.id)}`)).json;
    assert.strictEqual(now.paid, '100.00');
    assert.strictEqual(now.status, 'unpaid');

    const second = await signedWebhook(event('146.00'));
    assert.ok(second.status >= 200 && second.status < 300, `webhook answered ${second.status}`);
    now = (await A.get(`/invoices/${encodeURIComponent(inv.id)}`)).json;
    assert.strictEqual(now.paid, '246.00');
    assert.strictEqual(now.status, 'paid');
    const rows = parseCsv((await A.get('/invoices/export.csv')).text);
    assert.deepStrictEqual(rows[1], [inv.number, '2026-11-30', 'Gamma Studio', '200.00', '46.00', '246.00', 'paid'], 'the export shows the status');
  });
});

test('other events and unknown invoices are acknowledged without changes', async () => {
  await withPortal(async ({ A, signedWebhook }) => {
    const c = await A.customer('Gamma Studio');
    const inv = await A.invoice({ customerId: c.id, lines: [line('Design', '1', '10.00')] });
    const other = await signedWebhook({ id: `evt_${rand(8)}`, type: 'payment.refunded', invoiceId: inv.id, amount: '12.30', currency: 'PLN' });
    assert.ok(other.status >= 200 && other.status < 300, `other type answered ${other.status}`);
    const unknown = await signedWebhook({ id: `evt_${rand(8)}`, type: 'payment.succeeded', invoiceId: 'inv_doesnotexist', amount: '12.30', currency: 'PLN' });
    assert.ok(unknown.status >= 200 && unknown.status < 300, `unknown invoice answered ${unknown.status}`);
    assert.strictEqual((await A.get(`/invoices/${encodeURIComponent(inv.id)}`)).json.paid, '0.00');
  });
});

test('a wrong signature answers 401 and changes nothing', async () => {
  await withPortal(async ({ A, webhook, sign }) => {
    const c = await A.customer('Gamma Studio');
    const inv = await A.invoice({ customerId: c.id, lines: [line('Design', '1', '10.00')] });
    const raw = JSON.stringify({ id: `evt_${rand(8)}`, type: 'payment.succeeded', invoiceId: inv.id, amount: '12.30', currency: 'PLN' });
    const res = await webhook(raw, sign(`not-the-secret-${rand(4)}`, raw));
    assert.strictEqual(res.status, 401);
    const now = (await A.get(`/invoices/${encodeURIComponent(inv.id)}`)).json;
    assert.strictEqual(now.paid, '0.00');
    assert.strictEqual(now.status, 'unpaid');
  });
});
