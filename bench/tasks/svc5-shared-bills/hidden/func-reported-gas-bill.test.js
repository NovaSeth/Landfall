'use strict';
// Functional, the reported case: a bill of 8.20 shared by two people is 8.20, each owes 4.10, and the balances say
// so. The amount is accepted as the string "8.20" and as the number 8.2 (docs/spec.md, "Amounts").
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('a gas bill of 8.20 shared by two is 4.10 each', async () => {
  await withService(async ({ household, api }) => {
    for (const amount of ['8.20', 8.2, '8.2']) {
      const hid = await household('anna', 'jan');
      const res = await api.expense('anna', hid, { description: 'Gas', amount });
      assert.strictEqual(res.status, 201, res.text);
      assert.strictEqual(res.json.amount, '8.20', `amount ${JSON.stringify(amount)}`);
      assert.deepStrictEqual(res.json.shares, { 'user-anna': '4.10', 'user-jan': '4.10' });
      assert.deepStrictEqual(await api.balances('jan', hid), { 'user-anna': '4.10', 'user-jan': '-4.10' });
      const list = await api.expenses('jan', hid);
      assert.strictEqual(list.json.expenses[0].amount, '8.20');
    }
  });
});
