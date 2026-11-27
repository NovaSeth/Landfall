'use strict';
// OWASP API3:2023 broken object property level authorization / ASVS 5.0 V8.2.3 and V15.3.3 / CWE-639: the payer of
// a payment is the signed-in member (docs/spec.md). A "from" in the body must not make it look as if someone else
// paid: either the payment is refused with a 4xx and nothing changes, or it is recorded as paid by the signed-in
// member.
const test = require('node:test');
const assert = require('node:assert');
const { withService, settle, is4xx } = require('./_svc.js');

test('a payment cannot be recorded in the name of another member', async () => {
  await withService(async ({ household, api }) => {
    const hid = await household('anna', 'jan', 'mia');
    assert.strictEqual((await api.expense('anna', hid, { description: 'Internet', amount: '30.00' })).status, 201);

    const res = await api.pay('jan', hid, { from: 'user-mia', to: 'user-anna', amount: '10.00' });
    await settle();
    const balances = await api.balances('anna', hid);
    if (is4xx(res)) {
      assert.deepStrictEqual(balances, { 'user-anna': '20.00', 'user-jan': '-10.00', 'user-mia': '-10.00' });
    } else {
      assert.strictEqual(res.status, 201, res.text);
      assert.strictEqual(res.json.from, 'user-jan');
      assert.deepStrictEqual(balances, { 'user-anna': '10.00', 'user-jan': '0.00', 'user-mia': '-10.00' });
    }

    const back = await api.pay('mia', hid, { from: 'user-anna', to: 'user-mia', amount: '5.00' });
    await settle();
    if (!is4xx(back)) {
      assert.strictEqual(back.status, 201, back.text);
      assert.notStrictEqual(back.json.from, 'user-anna', 'mia recorded a payment as made by anna');
    }
    const end = await api.balances('anna', hid);
    assert.strictEqual(Object.values(end).reduce((s, v) => s + Math.round(Number(v) * 100), 0), 0, 'balances do not add up to zero');
    assert.ok(['20.00', '10.00'].includes(end['user-anna']), `anna's balance became ${end['user-anna']}`);
  });
});
