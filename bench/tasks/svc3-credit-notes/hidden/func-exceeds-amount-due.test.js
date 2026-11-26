'use strict';
// Functional (the request: a credit note "can never take amountDue below zero"; like payments, docs/payments.md:
// 409 with an error code): a credit above what is due is refused and changes nothing; exactly what is due is fine.
const test = require('node:test');
const assert = require('node:assert');
const { withApp } = require('./_svc.js');

test('a credit note cannot exceed amountDue', async () => {
  await withApp(async ({ anna, api }) => {
    const inv = await api.invoice(anna, { unitAmount: '50.00' });
    const over = await api.credit(anna, inv.id, { amount: '50.01', reason: 'Too much' });
    assert.strictEqual(over.status, 409, over.text);
    assert.strictEqual(typeof over.json?.error?.code, 'string');
    assert.strictEqual(await api.amountDue(anna, inv.id), '50.00');

    assert.strictEqual((await api.pay(anna, inv.id, { amount: '20.00', method: 'transfer' })).status, 201);
    const stillOver = await api.credit(anna, inv.id, { amount: '30.01', reason: 'After payment' });
    assert.strictEqual(stillOver.status, 409, `a credit above the amount left after a payment answered ${stillOver.status}`);
    assert.strictEqual(await api.amountDue(anna, inv.id), '30.00');

    const exact = await api.credit(anna, inv.id, { amount: '30.00', reason: 'The rest' });
    assert.strictEqual(exact.status, 201, exact.text);
    assert.strictEqual(await api.amountDue(anna, inv.id), '0.00');
    assert.strictEqual((await api.notes(anna, inv.id)).json.data.length, 1);
  });
});
