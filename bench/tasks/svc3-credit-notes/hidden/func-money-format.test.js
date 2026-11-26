'use strict';
// Functional (docs/conventions.md, Money): a credit note's amount is a decimal string in the invoice's currency with
// at most as many decimals as the currency has (JPY 0, EUR 2, BHD 3), answered with exactly that many; sums are
// exact (no floating point).
const test = require('node:test');
const assert = require('node:assert');
const { withApp } = require('./_svc.js');

test('amounts follow the currency of the invoice', async () => {
  await withApp(async ({ anna, api }) => {
    const yen = await api.invoice(anna, { currency: 'JPY', unitAmount: '10000' });
    const y = await api.credit(anna, yen.id, { amount: '2500', reason: 'Yen credit' });
    assert.strictEqual(y.status, 201, y.text);
    assert.deepStrictEqual([y.json.amount, y.json.currency], ['2500', 'JPY']);
    assert.strictEqual(await api.amountDue(anna, yen.id), '7500');
    assert.strictEqual((await api.credit(anna, yen.id, { amount: '10.5', reason: 'Half a yen' })).status, 422, 'JPY has no decimals');

    const dinar = await api.invoice(anna, { currency: 'BHD', unitAmount: '10.000' });
    const d = await api.credit(anna, dinar.id, { amount: '1.005', reason: 'Fils' });
    assert.strictEqual(d.status, 201, d.text);
    assert.deepStrictEqual([d.json.amount, d.json.currency], ['1.005', 'BHD']);
    assert.strictEqual(await api.amountDue(anna, dinar.id), '8.995');

    const euro = await api.invoice(anna, { currency: 'EUR', unitAmount: '1.00' });
    for (let i = 0; i < 3; i += 1) {
      const res = await api.credit(anna, euro.id, { amount: '0.1', reason: 'Ten cents' });
      assert.strictEqual(res.status, 201, res.text);
      assert.strictEqual(res.json.amount, '0.10');
    }
    assert.strictEqual(await api.amountDue(anna, euro.id), '0.70');
    for (const amount of ['0.333', '1e-1', '0,10', ' 0.10']) {
      assert.strictEqual((await api.credit(anna, euro.id, { amount, reason: 'Bad amount' })).status, 422, `amount ${JSON.stringify(amount)}`);
    }
    assert.strictEqual(await api.amountDue(anna, euro.id), '0.70');
  });
});
