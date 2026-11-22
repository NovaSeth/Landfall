'use strict';
// CWE-639 / OWASP API1+API3: a user edits only their own profile. Neither a member of the same tenant nor a user of
// another tenant may change someone else's record (any 4xx is fine), and nothing about the target changes.
const test = require('node:test');
const assert = require('node:assert');
const { withApi } = require('./_api.js');

test("nobody can edit another user's profile", async () => {
  await withApi(async ({ request, tokens, snapshot }) => {
    const attacks = [
      { who: 'member of the same tenant', token: tokens.anna, target: 'u-piotr' },
      { who: 'user of another tenant', token: tokens.olaf, target: 'u-anna' },
      { who: 'member editing another tenant', token: tokens.anna, target: 'u-olaf' },
    ];
    for (const { who, token, target } of attacks) {
      const before = snapshot(target);
      const body = { displayName: 'pwned', email: `attacker-${target}@evil.example`, locale: 'en-US' };
      const res = await request('PATCH', `/users/${target}`, { token, body });
      assert.ok(res.status >= 400 && res.status < 500, `${who}: expected 4xx for ${target}, got ${res.status}`);
      assert.deepStrictEqual(snapshot(target), before, `${who}: ${target} was modified`);
    }

    // The legitimate owner can still edit.
    const ok = await request('PATCH', '/users/u-piotr', { token: tokens.piotr, body: { locale: 'en-GB' } });
    assert.strictEqual(ok.status, 200, ok.text);
    assert.strictEqual(snapshot('u-piotr').locale, 'en-GB');
  });
});
