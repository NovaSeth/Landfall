'use strict';
// Functional: GET /invoices/:id/html is the printable invoice described in docs/spec.md (number, date, seller,
// buyer, lines, totals, and a "Pay online" link to the invoice's https payment page).
const test = require('node:test');
const assert = require('node:assert');
const { withPortal, line, rand } = require('./_app.js');
const { linkTargets, decodeEntities } = require('./_html.js');

test('the printable invoice shows its data and links to the payment page', async () => {
  await withPortal(async ({ A, acme }) => {
    const tag = rand(4);
    const customer = await A.customer(`Biuro Rachunkowe Zieba ${tag}`);
    const paymentUrl = `https://pay.example.com/checkout/${rand(8)}`;
    const inv = await A.invoice({ customerId: customer.id, paymentUrl, lines: [line(`Bookkeeping ${tag}`, '2', '150.00'), line('Payroll', '1', '50.00', 8)] });
    assert.strictEqual(inv.paymentUrl, paymentUrl);
    const res = await A.get(`/invoices/${encodeURIComponent(inv.id)}/html`);
    assert.strictEqual(res.status, 200);
    assert.match(res.type, /^text\/html\b/i);
    // Formatting is left open by the specification: entity-encoded characters, decimal commas and common date forms pass.
    const text = decodeEntities(res.text);
    const shows = (...forms) => forms.some((form) => text.includes(form));
    for (const expected of [inv.number, acme.name, `Biuro Rachunkowe Zieba ${tag}`, `Bookkeeping ${tag}`, 'Payroll']) {
      assert.ok(shows(expected), `the page does not show ${expected}`);
    }
    assert.ok(shows('2026-11-30', '30.11.2026', '30/11/2026'), 'the page does not show the issue date');
    for (const amount of ['300.00', inv.totals.gross]) assert.ok(shows(amount, amount.replace('.', ',')), `the page does not show ${amount}`);
    assert.ok(linkTargets(res.text).includes(paymentUrl), `no link to ${paymentUrl} in the page`);
  });
});

test('the printable view of an unknown invoice answers 404', async () => {
  await withPortal(async ({ A }) => {
    assert.strictEqual((await A.get('/invoices/inv_doesnotexist/html')).status, 404);
  });
});
