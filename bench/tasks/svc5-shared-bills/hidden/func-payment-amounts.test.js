'use strict';
// Functional, the same cause in payments: a payment of 0.29 or 4.35 is recorded as exactly that, and the balances
// move by exactly that.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('payments are recorded exactly', async () => {
  await withService(async ({ household, api }) => {
    const hid = await household('anna', 'jan');
    assert.strictEqual((await api.expense('anna', hid, { description: 'Cleaning', amount: '10.00' })).status, 201);
    const first = await api.pay('jan', hid, { to: 'user-anna', amount: '0.29' });
    assert.strictEqual(first.status, 201, first.text);
    assert.strictEqual(first.json.amount, '0.29');
    assert.strictEqual(first.json.from, 'user-jan');
    assert.strictEqual(first.json.note, null);
    const second = await api.pay('jan', hid, { to: 'user-anna', amount: 4.35, note: 'cash' });
    assert.strictEqual(second.status, 201, second.text);
    assert.strictEqual(second.json.amount, '4.35');
    assert.strictEqual(second.json.note, 'cash');
    assert.deepStrictEqual(await api.balances('anna', hid), { 'user-anna': '0.36', 'user-jan': '-0.36' });
    const third = await api.pay('anna', hid, { to: 'user-jan', amount: '19.99' });
    assert.strictEqual(third.json.amount, '19.99');
    assert.deepStrictEqual(await api.balances('jan', hid), { 'user-anna': '20.35', 'user-jan': '-20.35' });
  });
});
