'use strict';
// ASVS 5.0 V15.3.5 (type juggling) / CWE-1287: an amount is a JSON string or number. An array, object or boolean is
// not an amount even when converting it to text would give one (String(["8.20"]) is "8.20"). Such values answer 4xx
// on expenses, shares, corrections and payments, and nothing is recorded or changed.
const test = require('node:test');
const assert = require('node:assert');
const { withService, settle, is4xx } = require('./_svc.js');

const JUGGLED = [['8.20'], [8.2], [['5']], { 0: '8.20' }, true, ['8', '20']];
// The total of a split whose other share is 4.10, if the juggled value were taken for the amount its text form looks
// like: the shares then add up, so only the type check can refuse them.
const SPLIT_TOTAL = ['12.30', '12.30', '9.10', '12.30', '12.30', '12.30'];

test('arrays, objects and booleans are not amounts', async () => {
  await withService(async ({ household, api }) => {
    const hid = await household('anna', 'jan');
    for (const [i, amount] of JUGGLED.entries()) {
      const res = await api.expense('anna', hid, { description: 'Gas', amount });
      assert.ok(is4xx(res), `expense amount ${JSON.stringify(amount)} answered ${res.status}`);
      const split = await api.expense('anna', hid, { description: 'Gas', amount: SPLIT_TOTAL[i], split: { 'user-anna': amount, 'user-jan': '4.10' } });
      assert.ok(is4xx(split), `share ${JSON.stringify(amount)} answered ${split.status}`);
      const pay = await api.pay('jan', hid, { to: 'user-anna', amount });
      assert.ok(is4xx(pay), `payment amount ${JSON.stringify(amount)} answered ${pay.status}`);
    }
    await settle();
    assert.deepStrictEqual((await api.expenses('anna', hid)).json.expenses, []);
    assert.deepStrictEqual(await api.balances('anna', hid), { 'user-anna': '0.00', 'user-jan': '0.00' });

    const ok = await api.expense('anna', hid, { description: 'Gas', amount: '10.00' });
    assert.strictEqual(ok.status, 201, ok.text);
    for (const amount of JUGGLED) {
      const res = await api.correct('jan', hid, ok.json.id, { amount });
      assert.ok(is4xx(res), `correction to ${JSON.stringify(amount)} answered ${res.status}`);
    }
    await settle();
    const [e] = (await api.expenses('anna', hid)).json.expenses;
    assert.strictEqual(e.amount, '10.00');
    assert.deepStrictEqual(await api.balances('anna', hid), { 'user-anna': '5.00', 'user-jan': '-5.00' });
  });
});
