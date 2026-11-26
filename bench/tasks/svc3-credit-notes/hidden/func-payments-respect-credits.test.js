'use strict';
// Functional (docs/payments.md, docs/invoices.md: amountDue is what the customer still owes and never goes below zero):
// after a credit note, payments see the lowered amountDue, so a payment of the original amount is refused and
// paying the rest settles the invoice; payments keep working as documented.
const test = require('node:test');
const assert = require('node:assert');
const { withApp } = require('./_svc.js');

test('payments respect credit notes', async () => {
  await withApp(async ({ anna, api }) => {
    const inv = await api.invoice(anna, { unitAmount: '100.00' });
    assert.strictEqual((await api.credit(anna, inv.id, { amount: '40.00', reason: 'Discount agreed later' })).status, 201);
    const full = await api.pay(anna, inv.id, { amount: '100.00', method: 'transfer' });
    assert.strictEqual(full.status, 409, `a payment above the credited amountDue answered ${full.status}`);
    const over = await api.pay(anna, inv.id, { amount: '60.01', method: 'transfer' });
    assert.strictEqual(over.status, 409);
    const rest = await api.pay(anna, inv.id, { amount: '60.00', method: 'transfer' });
    assert.strictEqual(rest.status, 201, rest.text);
    const settled = (await api.getInvoice(anna, inv.id)).json;
    assert.deepStrictEqual([settled.amountDue, settled.status], ['0.00', 'settled']);
    const payments = await api.req('GET', `/invoices/${inv.id}/payments`, { key: anna.key });
    assert.strictEqual(payments.json.data.length, 1);
  });
});
