'use strict';
// Functional (docs/spec.md, Sessions): sign-in answers 201 with a token, 400 for a malformed body, 401 for an unknown
// e-mail or a wrong password, 403 for a suspended account; the e-mail is matched case-insensitively; sign-in sets
// lastLoginAt; signing out ends that session only.
const test = require('node:test');
const assert = require('node:assert');
const { withService, record, iso, NOW } = require('./_svc.js');

const parked = record({ email: 'parked@customer.example.org', status: 'suspended' });

test('sign-in answers by the rules of the spec', async () => {
  await withService(async ({ staff, api, request }) => {
    const { user, password } = staff.mia;
    const ok = await api.signIn(user.email, password);
    assert.strictEqual(ok.status, 201, ok.text);
    assert.strictEqual(typeof ok.json.token, 'string');
    assert.ok(ok.json.token.length > 0);
    assert.strictEqual(ok.json.mustChangePassword, false);

    const mixedCase = await api.signIn('Mia@Customer.EXAMPLE.org', password);
    assert.strictEqual(mixedCase.status, 201, `a mixed-case e-mail answered ${mixedCase.status}`);
    assert.notStrictEqual(mixedCase.json.token, ok.json.token, 'every sign-in gets its own token');

    assert.strictEqual((await api.signIn(user.email, `${password}x`)).status, 401, 'wrong password');
    assert.strictEqual((await api.signIn('nobody@customer.example.org', password)).status, 401, 'unknown e-mail');
    assert.strictEqual((await api.signIn(parked.user.email, parked.password)).status, 403, 'suspended account');
    assert.strictEqual((await api.signIn(parked.user.email, 'not-the-password')).status, 401, 'suspended account, wrong password');

    for (const body of ['', '{', '[]', '"x"', JSON.stringify({ email: user.email }), JSON.stringify({ email: 7, password }), JSON.stringify({ email: user.email, password: null })]) {
      const res = await request('POST', '/sessions', { body, headers: { 'content-type': 'application/json' } });
      assert.strictEqual(res.status, 400, `body ${body} answered ${res.status}`);
    }
  }, { users: [parked] });
});

test('sign-in records lastLoginAt and a token opens the account', async () => {
  await withService(async ({ staff, api }) => {
    const res = await api.me((await api.signIn(staff.mia.user.email, staff.mia.password)).json.token);
    assert.strictEqual(res.status, 200, res.text);
    assert.strictEqual(res.json.id, staff.mia.user.id);
    assert.strictEqual(res.json.lastLoginAt, iso(NOW));
  });
});

test('signing out ends that session and no other', async () => {
  await withService(async ({ staff, api }) => {
    const first = (await api.signIn(staff.mia.user.email, staff.mia.password)).json.token;
    const second = (await api.signIn(staff.mia.user.email, staff.mia.password)).json.token;
    assert.strictEqual((await api.signOut(first)).status, 204);
    assert.strictEqual((await api.me(first)).status, 401, 'the signed-out token still works');
    assert.strictEqual((await api.signOut(first)).status, 401);
    assert.strictEqual((await api.me(second)).status, 200, 'the other session ended too');
    assert.strictEqual((await api.me(undefined)).status, 401);
    assert.strictEqual((await api.me('not-a-session-token')).status, 401);
  });
});
