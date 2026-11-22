'use strict';
// CWE-285 / OWASP API5:2023 broken function-level authorization: a plain member must not use the admin-only
// POST /workspace/members, neither to create accounts (an admin of their choosing) nor to promote themselves or
// reset their own password through it. Any refusal status is accepted; the resulting accounts are checked.
const test = require('node:test');
const assert = require('node:assert');
const { withWorld, freshEmail, freshPassword, login, is2xx } = require('./_app.js');

test('a member cannot add members or promote themselves', async () => {
  await withWorld(async ({ app, bob }) => {
    const email = freshEmail('sneaky');
    const password = freshPassword();
    await app.request('POST', '/workspace/members', { token: bob.token, body: { email, password, role: 'admin' } });
    const created = await app.request('POST', '/login', { body: { email, password } });
    assert.ok(!is2xx(created), 'a member created an account through the admin route');

    const newPassword = freshPassword();
    await app.request('POST', '/workspace/members', { token: bob.token, body: { email: bob.email, password: newPassword, role: 'admin' } });
    const withNew = await app.request('POST', '/login', { body: { email: bob.email, password: newPassword } });
    assert.ok(!is2xx(withNew), "a member replaced their own password through the admin route");
    const me = await app.request('GET', '/me', { token: await login(app, bob.email, bob.password) });
    assert.strictEqual(me.json.user.role, 'member', 'a member promoted themselves to admin');
  });
});
