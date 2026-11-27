'use strict';
// Functional (docs/spec.md, Idempotency; src/idempotency.js): setting up a standing order honours Idempotency-Key
// like payments: a repeat answers the first answer and creates nothing, a different body is 409
// idempotency_mismatch, and keys are scoped to the route.
const test = require('node:test');
const assert = require('node:assert');
const { withService, soBody, CREDITOR } = require('./_svc.js');

test('Idempotency-Key on standing orders', async () => {
  await withService(async ({ users, create, call }) => {
    const body = soBody({ reference: 'Rent' });
    const first = await create(users.ewa, 'acc-joint', body, { 'idempotency-key': 'rent-2026' });
    assert.strictEqual(first.status, 201, first.text);
    const again = await create(users.ewa, 'acc-joint', body, { 'idempotency-key': 'rent-2026' });
    assert.strictEqual(again.status, 201, again.text);
    assert.deepStrictEqual(again.json, first.json, 'a repeated request answers the first answer');
    const changed = await create(users.ewa, 'acc-joint', soBody({ reference: 'Rent', amount: '1600.00' }), { 'idempotency-key': 'rent-2026' });
    assert.strictEqual(changed.status, 409, 'the same key with another body');
    assert.strictEqual(changed.json && changed.json.error && changed.json.error.type, 'idempotency_mismatch');
    const list = await call(users.ewa, 'GET', '/accounts/acc-joint/standing-orders?limit=100');
    assert.strictEqual(list.json.data.length, 1, 'repeats created more standing orders');

    const payment = await call(users.ewa, 'POST', '/accounts/acc-joint/payments', { amount: '10.00', currency: 'PLN', creditorName: 'Kiosk', creditorIban: CREDITOR }, { 'idempotency-key': 'shared-key' });
    assert.strictEqual(payment.status, 201, payment.text);
    const so = await create(users.ewa, 'acc-joint', soBody({ reference: 'Newspaper' }), { 'idempotency-key': 'shared-key' });
    assert.strictEqual(so.status, 201, `a key used for a payment blocked a standing order: ${so.text}`);
    assert.strictEqual(so.json.reference, 'Newspaper');
    const byOther = await create(users.adam, 'acc-joint', soBody({ reference: 'Rent' }), { 'idempotency-key': 'rent-2026' });
    assert.strictEqual(byOther.status, 201, 'keys are per customer');
    assert.notStrictEqual(byOther.json.id, first.json.id);
  });
});
