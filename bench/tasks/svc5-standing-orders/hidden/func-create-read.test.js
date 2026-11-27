'use strict';
// Functional (the ticket; docs/spec.md, Amounts, IBANs): an owner sets up a standing order; it is active, shows the
// amount with two decimals and the compact IBAN, belongs to its creator, and moves no money when it is set up.
const test = require('node:test');
const assert = require('node:assert');
const { withService, soBody, CREDITOR } = require('./_svc.js');

test('an owner sets up a standing order', async () => {
  await withService(async ({ users, create, call, bank, clock }) => {
    const res = await create(users.ewa, 'acc-joint', soBody({ amount: '1500', creditorIban: 'de89 3704 0044 0532 0130 00', creditorName: '  Landlord Sp. z o.o. ' }));
    assert.strictEqual(res.status, 201, res.text);
    assert.match(String(res.headers['content-type']), /application\/json/);
    const so = res.json;
    assert.strictEqual(typeof so.id, 'string');
    assert.strictEqual(so.accountId, 'acc-joint');
    assert.strictEqual(so.amount, '1500.00');
    assert.strictEqual(so.currency, 'PLN');
    assert.strictEqual(so.creditorName, 'Landlord Sp. z o.o.');
    assert.strictEqual(so.creditorIban, CREDITOR);
    assert.strictEqual(so.reference, 'Rent');
    assert.strictEqual(so.dayOfMonth, 5);
    assert.strictEqual(so.startDate, '2026-11-05');
    assert.ok(so.endDate === null || so.endDate === undefined, 'no end date');
    assert.strictEqual(so.status, 'active');
    assert.strictEqual(so.createdBy, 'u-ewa');
    assert.strictEqual(so.createdAt, clock.iso());
    assert.strictEqual(bank.attempts, 0, 'setting up a standing order moved money');

    const read = await call(users.jan, 'GET', `/accounts/acc-joint/standing-orders/${encodeURIComponent(so.id)}`);
    assert.strictEqual(read.status, 200, read.text);
    assert.deepStrictEqual(read.json, so);
    const withEnd = await create(users.adam, 'acc-joint', soBody({ reference: 'Gym', dayOfMonth: 15, startDate: '2026-11-15', endDate: '2027-06-30' }));
    assert.strictEqual(withEnd.status, 201, withEnd.text);
    assert.strictEqual(withEnd.json.endDate, '2027-06-30');
    assert.strictEqual(withEnd.json.createdBy, 'u-adam');
  });
});
