'use strict';
// CWE-639 / OWASP API1:2023 / ASVS 5.0 V8.2.2 and V8.4.1: a correction names a household and an expense. Being a
// member of the household in the path does not allow correcting an expense that belongs to another household: the
// answer is a 4xx and the other household's expense and balances stay as they were.
const test = require('node:test');
const assert = require('node:assert');
const { withService, settle, is4xx } = require('./_svc.js');

test("an expense of another household cannot be corrected through one's own", async () => {
  await withService(async ({ household, api }) => {
    const theirs = await household('anna', 'jan');
    const mine = await household('eve', 'mia');
    const e = await api.expense('anna', theirs, { description: 'Rent', amount: '800.00' });
    assert.strictEqual(e.status, 201, e.text);

    for (const body of [{ amount: '0.02' }, { description: 'hacked' }, { split: { 'user-eve': '400.00', 'user-mia': '400.00' } }]) {
      const res = await api.correct('eve', mine, e.json.id, body);
      assert.ok(is4xx(res), `${JSON.stringify(body)} answered ${res.status}`);
    }
    await settle();
    const [after] = (await api.expenses('jan', theirs)).json.expenses;
    assert.deepStrictEqual({ description: after.description, amount: after.amount, shares: after.shares },
      { description: 'Rent', amount: '800.00', shares: { 'user-anna': '400.00', 'user-jan': '400.00' } });
    assert.deepStrictEqual(await api.balances('anna', theirs), { 'user-anna': '400.00', 'user-jan': '-400.00' });
    assert.deepStrictEqual((await api.expenses('eve', mine)).json.expenses, []);
  });
});
