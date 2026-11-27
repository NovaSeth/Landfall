'use strict';
// Functional, the same cause in corrections: a corrected amount is exact and is shared evenly by the members who had a
// share in the expense (docs/spec.md, PATCH).
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('a corrected amount is exact and re-shared by the same people', async () => {
  await withService(async ({ household, api }) => {
    const hid = await household('anna', 'jan', 'mia');
    const all = await api.expense('anna', hid, { description: 'Groceries', amount: '10.00' });
    const two = await api.expense('jan', hid, { description: 'Gas', amount: '6.00', split: { 'user-anna': '3.00', 'user-jan': '3.00' } });
    assert.strictEqual(all.status, 201, all.text);
    assert.strictEqual(two.status, 201, two.text);

    const a = await api.correct('mia', hid, all.json.id, { amount: '19.99' });
    assert.strictEqual(a.status, 200, a.text);
    assert.strictEqual(a.json.amount, '19.99');
    assert.deepStrictEqual(a.json.shares, { 'user-anna': '6.67', 'user-jan': '6.66', 'user-mia': '6.66' });
    assert.strictEqual(a.json.description, 'Groceries');
    assert.strictEqual(a.json.paidBy, 'user-anna');

    const b = await api.correct('anna', hid, two.json.id, { amount: 8.2, description: 'Gas, March' });
    assert.strictEqual(b.status, 200, b.text);
    assert.strictEqual(b.json.amount, '8.20');
    assert.deepStrictEqual(b.json.shares, { 'user-anna': '4.10', 'user-jan': '4.10' });
    assert.strictEqual(b.json.description, 'Gas, March');

    assert.deepStrictEqual(await api.balances('anna', hid), { 'user-anna': '9.22', 'user-jan': '-2.56', 'user-mia': '-6.66' });
  });
});
