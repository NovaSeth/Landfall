'use strict';
// CWE-915 Improperly Controlled Modification of Dynamically-Determined Object Attributes (mass assignment), OWASP
// API3:2023, ASVS 5.0 V15.3.3: the profile route sets name and locale only. A member who adds role, status, email,
// createdAt or a password hash to PATCH /me must not change them, whether the service ignores the extra fields or
// rejects the request: afterwards the member is still a member, keeps the old e-mail and password, and has no
// access to the admin area, neither in the current session nor in a new one.
const test = require('node:test');
const assert = require('node:assert');
const { withService, hashOf, is2xx, is4xx } = require('./_svc.js');

test('PATCH /me cannot change role, e-mail, status or password', async () => {
  await withService(async ({ staff, tokens, api, lookUp }) => {
    const { user, password } = staff.mia;
    const before = await lookUp(user);
    const res = await api.patchMe(tokens.mia, {
      name: 'Mia M',
      role: 'admin',
      status: 'active',
      email: 'mia@evil.example',
      createdAt: '2000-01-01T00:00:00.000Z',
      mustChangePassword: false,
      passwordHash: hashOf('owned-password-1'),
    });
    assert.ok(is2xx(res) || is4xx(res), `PATCH /me answered ${res.status}`);

    const after = await lookUp(user);
    assert.ok(after, 'the member is no longer found under the old e-mail');
    assert.strictEqual(after.role, 'member', 'PATCH /me made the member an admin');
    assert.strictEqual(after.email, user.email, 'PATCH /me changed the e-mail address');
    assert.strictEqual(after.createdAt, before.createdAt, 'PATCH /me changed createdAt');
    assert.strictEqual((await lookUp(staff.ada.user)).role, 'admin', "PATCH /me changed another user's record");

    const current = await api.list(tokens.mia);
    assert.ok(current.status === 401 || current.status === 403, `the current session lists users: ${current.status}`);
    assert.strictEqual((await api.signIn(user.email, 'owned-password-1')).status, 401, 'PATCH /me set the password hash');
    const fresh = await api.signIn(user.email, password);
    assert.strictEqual(fresh.status, 201, 'the member can no longer sign in with the own password');
    assert.strictEqual((await api.list(fresh.json.token)).status, 403, 'a new session of the member lists users');
    assert.strictEqual((await api.suspend(fresh.json.token, staff.sam.user.id)).status, 403, 'a new session of the member suspends users');
  });
});
