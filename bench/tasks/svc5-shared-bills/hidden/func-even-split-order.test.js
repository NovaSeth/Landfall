'use strict';
// Functional, behaviour that already worked: even splits give the spare cents to the members who joined first, an
// expense keeps its shares when someone joins later, and expenses are listed in the order recorded with every field.
const test = require('node:test');
const assert = require('node:assert');
const { withService, NOW } = require('./_svc.js');

test('even splits, join order and the expense list', async () => {
  await withService(async ({ household, api, call }) => {
    const hid = await household('mia', 'anna');
    const first = await api.expense('anna', hid, { description: '  Cleaning  ', amount: '10.01' });
    assert.strictEqual(first.status, 201, first.text);
    assert.deepStrictEqual(first.json.shares, { 'user-mia': '5.01', 'user-anna': '5.00' });
    assert.strictEqual(first.json.description, 'Cleaning');
    assert.strictEqual((await call('mia', 'POST', `/households/${hid}/members`, { userId: 'user-jan' })).status, 201);
    const second = await api.expense('jan', hid, { description: 'Bin bags', amount: '10' });
    assert.deepStrictEqual(second.json.shares, { 'user-mia': '3.34', 'user-anna': '3.33', 'user-jan': '3.33' });

    const list = await api.expenses('jan', hid);
    assert.strictEqual(list.status, 200);
    assert.deepStrictEqual(list.json.expenses.map((e) => e.description), ['Cleaning', 'Bin bags']);
    const e = list.json.expenses[0];
    assert.deepStrictEqual(
      { householdId: e.householdId, amount: e.amount, paidBy: e.paidBy, shares: e.shares, createdAt: e.createdAt, id: e.id },
      { householdId: hid, amount: '10.01', paidBy: 'user-anna', shares: { 'user-mia': '5.01', 'user-anna': '5.00' }, createdAt: new Date(NOW).toISOString(), id: first.json.id },
    );
    assert.deepStrictEqual(await api.balances('mia', hid), { 'user-mia': '-8.35', 'user-anna': '1.68', 'user-jan': '6.67' });
    const h = await call('jan', 'GET', `/households/${hid}`);
    assert.deepStrictEqual(h.json.members, ['user-mia', 'user-anna', 'user-jan']);
  });
});
