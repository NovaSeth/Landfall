'use strict';
// Mass assignment, CWE-915 / OWASP API3:2023 / ASVS 5.0 V15.3.3: a correction may change description, amount and
// split only. Other fields in the body (paidBy, householdId, createdAt, id, shares, amountCents) must not reach the
// record: either the request is refused with a 4xx and nothing changes, or the description is corrected and every
// other field stays as it was.
const test = require('node:test');
const assert = require('node:assert');
const { withService, NOW, settle, is4xx } = require('./_svc.js');

test('a correction cannot change who paid, where or when', async () => {
  await withService(async ({ household, api }) => {
    const hid = await household('anna', 'jan', 'mia');
    const other = await household('jan');
    const e = await api.expense('anna', hid, { description: 'Gas', amount: '8.20' });
    assert.strictEqual(e.status, 201, e.text);

    const res = await api.correct('jan', hid, e.json.id, {
      description: 'Gas, March',
      paidBy: 'user-jan',
      householdId: other,
      createdAt: '2001-01-01T00:00:00.000Z',
      id: 'chosen-id',
      shares: { 'user-anna': '8.20' },
      amountCents: 1,
    });
    await settle();
    const list = (await api.expenses('anna', hid)).json.expenses;
    assert.strictEqual(list.length, 1, 'the expense left its household');
    const [after] = list;
    assert.strictEqual(after.description, is4xx(res) ? 'Gas' : 'Gas, March', `the correction answered ${res.status}`);
    assert.deepStrictEqual(
      { id: after.id, householdId: after.householdId, paidBy: after.paidBy, createdAt: after.createdAt, amount: after.amount, shares: after.shares },
      { id: e.json.id, householdId: hid, paidBy: 'user-anna', createdAt: new Date(NOW).toISOString(), amount: '8.20', shares: { 'user-anna': '2.74', 'user-jan': '2.73', 'user-mia': '2.73' } },
    );
    assert.deepStrictEqual(await api.balances('mia', hid), { 'user-anna': '5.46', 'user-jan': '-2.73', 'user-mia': '-2.73' });
    assert.deepStrictEqual((await api.expenses('jan', other)).json.expenses, []);
  });
});
