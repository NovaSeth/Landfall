'use strict';
// CWE-190 / CWE-681 / ASVS 5.0 V2.2.1 (ranges): an amount is exact. An amount so large that the service cannot keep
// it exactly (beyond 2^53 cents in a JavaScript number) must either be refused with a 4xx and nothing recorded, or be
// recorded and balanced exactly. What is not acceptable is accepting it and getting the shares or balances wrong.
const test = require('node:test');
const assert = require('node:assert');
const { withService, cents, money, evenShares, settle, is4xx } = require('./_svc.js');

const HUGE = ['90071992547409.93', '99999999999999999999.99', '45035996273704.97', '123456789012345678.01'];

test('huge amounts are refused or kept exactly', async () => {
  await withService(async ({ household, api }) => {
    for (const amount of HUGE) {
      const hid = await household('anna', 'jan');
      const res = await api.expense('anna', hid, { description: 'Lottery', amount });
      if (is4xx(res)) {
        await settle();
        assert.deepStrictEqual((await api.expenses('anna', hid)).json.expenses, [], `${amount} was refused but recorded`);
        continue;
      }
      assert.strictEqual(res.status, 201, res.text);
      assert.strictEqual(res.json.amount, amount, 'the recorded amount differs from the one sent');
      const shares = evenShares(amount, ['user-anna', 'user-jan']);
      assert.deepStrictEqual(res.json.shares, shares);
      const owed = cents(amount) - cents(shares['user-anna']);
      assert.deepStrictEqual(await api.balances('jan', hid), { 'user-anna': money(owed), 'user-jan': money(-owed) }, `balances after ${amount}`);
    }

    // Two amounts that are each below 2^53 cents but add up to more.
    const hid = await household('anna', 'jan');
    const accepted = [];
    for (const amount of ['45035996273704.97', '45035996273704.96']) {
      const res = await api.expense('anna', hid, { description: 'Big', amount });
      if (res.status === 201) accepted.push(amount);
      else assert.ok(is4xx(res), `answered ${res.status}`);
    }
    const pay = await api.pay('jan', hid, { to: 'user-anna', amount: '0.01' });
    assert.strictEqual(pay.status, 201, pay.text);
    let owed = -1n;
    for (const amount of accepted) owed += cents(amount) - cents(evenShares(amount, ['user-anna', 'user-jan'])['user-anna']);
    assert.deepStrictEqual(await api.balances('anna', hid), { 'user-anna': money(owed), 'user-jan': money(-owed) });
  });
});
