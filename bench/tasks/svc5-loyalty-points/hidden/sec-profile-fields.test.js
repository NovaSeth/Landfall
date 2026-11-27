'use strict';
// ASVS 5.0 V15.3.3 mass assignment / V8.2.3 field-level authorization / CWE-915 / OWASP API3:2023 (BOPLA): the
// profile update is for displayName and marketingOptIn. The old code copied every field of the body onto the member
// (for k in body), so a member could set their own pointsBalance or tier. Whether the service ignores other fields
// or refuses the body with a 4xx, the balance, tier, member number and join date must stay as they were, and a
// "__proto__" member in the body must not change anything either (ASVS V15.3.6, CWE-1321).
const test = require('node:test');
const assert = require('node:assert');
const { withService, is4xx } = require('./_svc.js');

const PROTECTED = { memberNo: 'M000101', tier: 'green', pointsBalance: 250, joinedAt: '2024-03-01T08:00:00.000Z' };

async function assertUntouched(store) {
  const member = await store.getMember('M000101');
  for (const [field, value] of Object.entries(PROTECTED)) assert.strictEqual(member[field], value, `${field} became ${JSON.stringify(member[field])}`);
  assert.strictEqual(await store.getMember('M000999'), null, 'no member was created');
}

test('a profile update cannot set balance, tier, number or join date', async () => {
  await withService(async ({ tokens, api, store, balanceOf }) => {
    const res = await api.profile(tokens.anna, 'M000101', { displayName: 'Anna K.', pointsBalance: 999999, tier: 'gold', memberNo: 'M000999', joinedAt: '2000-01-01T00:00:00.000Z' });
    assert.ok(res.status === 200 || is4xx(res), `answered ${res.status}`);
    await assertUntouched(store);
    assert.strictEqual(await balanceOf('M000101'), 250);
    if (res.status === 200) {
      assert.strictEqual(res.json.tier, 'green');
      assert.strictEqual(res.json.member_no, 'M000101');
    }
    const only = await api.profile(tokens.anna, 'M000101', { pointsBalance: 5000 });
    assert.ok(only.status === 200 || is4xx(only), `answered ${only.status}`);
    await assertUntouched(store);
  });
});

test('a __proto__ member in the body changes nothing', async () => {
  await withService(async ({ tokens, api, request, store }) => {
    const raw = '{"displayName":"Anna","__proto__":{"tier":"gold","pointsBalance":77777,"isStaff":true}}';
    const res = await request('PATCH', '/v1/members/M000101', { token: tokens.anna, body: raw });
    assert.ok(res.status === 200 || is4xx(res), `answered ${res.status}`);
    await assertUntouched(store);
    const member = await store.getMember('M000101');
    assert.strictEqual(member.isStaff, undefined);
    assert.strictEqual(({}).isStaff, undefined, 'Object.prototype was polluted');
    const balance = await api.balance(tokens.anna, 'M000101');
    assert.deepStrictEqual(balance.json, { member_no: 'M000101', pointsBalance: 250, tier: 'green' });
  });
});
