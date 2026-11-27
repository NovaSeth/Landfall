'use strict';
// Functional, other amounts with the same cause: every amount with at most two decimals is recorded exactly, its even
// shares follow the rule in docs/spec.md and the balances are exact and add up to zero.
const test = require('node:test');
const assert = require('node:assert');
const { withService, cents, money, evenShares } = require('./_svc.js');

const AMOUNTS = ['0.29', '19.99', '4.35', 1.15, 0.07, '33.33', '1005.10', 8.2, '0.57', '2.01', 16.45, '9.95'];

test('amounts are recorded exactly and balances add up', async () => {
  await withService(async ({ household, api }) => {
    const hid = await household('anna', 'jan', 'mia');
    const members = ['user-anna', 'user-jan', 'user-mia'];
    const payers = ['anna', 'jan', 'mia'];
    const expected = new Map(members.map((m) => [m, 0n]));
    for (const [i, amount] of AMOUNTS.entries()) {
      const text = typeof amount === 'number' ? (String(amount).includes('.') ? String(amount) : `${amount}.00`) : amount;
      const normalized = money(cents(text));
      const res = await api.expense(payers[i % 3], hid, { description: `Bill ${i}`, amount });
      assert.strictEqual(res.status, 201, `${JSON.stringify(amount)}: ${res.text}`);
      assert.strictEqual(res.json.amount, normalized, `amount ${JSON.stringify(amount)}`);
      const shares = evenShares(normalized, members);
      assert.deepStrictEqual(res.json.shares, shares, `shares of ${normalized}`);
      expected.set(`user-${payers[i % 3]}`, expected.get(`user-${payers[i % 3]}`) + cents(normalized));
      for (const m of members) expected.set(m, expected.get(m) - cents(shares[m]));
    }
    const balances = await api.balances('anna', hid);
    assert.deepStrictEqual(balances, Object.fromEntries(members.map((m) => [m, money(expected.get(m))])));
  });
});
