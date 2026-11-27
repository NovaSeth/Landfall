'use strict';
// Functional, the same cause in custom splits: shares that add up exactly to the amount are accepted (1.15 = 0.58 +
// 0.57), on a new expense and in a correction, and the balances follow them.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('custom splits that add up are accepted', async () => {
  await withService(async ({ household, api }) => {
    const hid = await household('anna', 'jan', 'mia');
    const coffee = await api.expense('anna', hid, { description: 'Coffee', amount: '1.15', split: { 'user-anna': '0.58', 'user-jan': '0.57' } });
    assert.strictEqual(coffee.status, 201, coffee.text);
    assert.deepStrictEqual(coffee.json.shares, { 'user-anna': '0.58', 'user-jan': '0.57' });

    const internet = await api.expense('jan', hid, { description: 'Internet', amount: 19.99, split: { 'user-jan': 9.99, 'user-mia': '10' } });
    assert.strictEqual(internet.status, 201, internet.text);
    assert.deepStrictEqual(internet.json.shares, { 'user-jan': '9.99', 'user-mia': '10.00' });

    const fixed = await api.correct('mia', hid, coffee.json.id, { split: { 'user-anna': '0.29', 'user-jan': '0.29', 'user-mia': '0.57' } });
    assert.strictEqual(fixed.status, 200, fixed.text);
    assert.strictEqual(fixed.json.amount, '1.15');
    assert.deepStrictEqual(fixed.json.shares, { 'user-anna': '0.29', 'user-jan': '0.29', 'user-mia': '0.57' });

    const refused = await api.expense('anna', hid, { description: 'Coffee', amount: '1.15', split: { 'user-anna': '0.58', 'user-jan': '0.58' } });
    assert.strictEqual(refused.status, 400, 'shares adding up to 1.16 are refused');

    assert.deepStrictEqual(await api.balances('anna', hid), { 'user-anna': '0.86', 'user-jan': '9.71', 'user-mia': '-10.57' });
  });
});
