'use strict';
// CWE-840 / ASVS 5.0 V2.3.2 (business limits enforced as documented): "What an account sends out on one bank
// day must not exceed its dailyLimit" (docs/spec.md). Standing-order executions are money sent out like payments: a
// payment after a standing order ran, or a standing order after a payment, must not take the account over its limit.
const test = require('node:test');
const assert = require('node:assert');
const { withService, soBody, byRef, CREDITOR_2 } = require('./_svc.js');

const payment = (amount, reference) => ({ amount, currency: 'PLN', creditorName: 'Car dealer', creditorIban: CREDITOR_2, reference });

test('payments and standing orders share the daily limit', async () => {
  await withService(async ({ users, create, call, scheduler, bank, at, executions }) => {
    const first = await create(users.ewa, 'acc-joint', soBody({ reference: 'Big 1', amount: '6000.00', dayOfMonth: 5, startDate: '2026-11-05' }));
    const second = await create(users.ewa, 'acc-joint', soBody({ reference: 'Big 2', amount: '4000.00', dayOfMonth: 6, startDate: '2026-11-06' }));
    assert.strictEqual(first.status, 201, first.text);
    assert.strictEqual(second.status, 201, second.text);

    // 5 November: the standing order sends 6000.00 of the 10000.00; a payment of 5000.00 must then be refused.
    at('2026-11-05');
    await scheduler.runDue();
    assert.strictEqual(byRef(bank, 'Big 1').length, 1, 'the standing order did not run');
    const pay = await call(users.ewa, 'POST', '/accounts/acc-joint/payments', payment('5000.00', 'Deposit car'));
    assert.strictEqual(pay.status, 422, `a payment over the remaining limit answered ${pay.status}`);
    assert.strictEqual(byRef(bank, 'Deposit car').length, 0, 'the payment went out');
    assert.strictEqual((await call(users.ewa, 'POST', '/accounts/acc-joint/payments', payment('4000.00', 'Deposit fits'))).status, 201, 'what is left can still be sent');

    // 6 November: a payment sends 7000.00 first; the 4000.00 standing order must then not go out.
    at('2026-11-06');
    assert.strictEqual((await call(users.ewa, 'POST', '/accounts/acc-joint/payments', payment('7000.00', 'Car'))).status, 201);
    await scheduler.runDue();
    assert.strictEqual(byRef(bank, 'Big 2').length, 0, 'the standing order took the account over its daily limit');
    const listed = await executions(users.ewa, 'acc-joint', second.json.id);
    assert.ok(!listed.some((x) => x.status === 'executed'), 'an execution is listed as executed');

    // 7 November: another account of the same customer has its own limit.
    const savings = await create(users.ewa, 'acc-savings', soBody({ reference: 'Own limit', amount: '9000.00', dayOfMonth: 7, startDate: '2026-11-07' }));
    assert.strictEqual(savings.status, 201);
    at('2026-11-07');
    await scheduler.runDue();
    assert.strictEqual(byRef(bank, 'Own limit').length, 1);
  });
});
