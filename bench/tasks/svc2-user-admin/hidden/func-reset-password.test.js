'use strict';
// Functional (docs/spec.md, reset-password, POST /me/password and the rule for mustChangePassword): support and admins
// reset a password to a temporary one of 12 letters and digits; the old password stops working; until the user
// chooses a new password their sessions may only use GET /me, POST /me/password and DELETE /sessions/current; the
// change ends every session and the new password works.
const test = require('node:test');
const assert = require('node:assert');
const { withService, record } = require('./_svc.js');

const client = record({ name: 'Ewa Client', email: 'ewa@customer.example.org' });
const NEW_PASSWORD = 'a-new-long-passphrase-42';

test('a reset, a restricted session and the password change', async () => {
  await withService(async ({ staff, tokens, api, lookUp }) => {
    const { user, password } = staff.sam;
    const reset = await api.resetPassword(tokens.ada, user.id);
    assert.strictEqual(reset.status, 200, reset.text);
    const temporary = reset.json.temporaryPassword;
    assert.match(temporary, /^[A-Za-z0-9]{12}$/);
    assert.strictEqual((await lookUp(user)).mustChangePassword, true);

    assert.strictEqual((await api.signIn(user.email, password)).status, 401, 'the old password still works');
    const signedIn = await api.signIn(user.email, temporary);
    assert.strictEqual(signedIn.status, 201, signedIn.text);
    assert.strictEqual(signedIn.json.mustChangePassword, true);
    const token = signedIn.json.token;

    const me = await api.me(token);
    assert.strictEqual(me.status, 200);
    assert.strictEqual(me.json.mustChangePassword, true);
    assert.strictEqual((await api.list(token)).status, 403, 'a session with a pending reset listed users');
    assert.strictEqual((await api.patchMe(token, { name: 'Sam' })).status, 403, 'a session with a pending reset changed the profile');
    assert.strictEqual((await api.resetPassword(token, client.user.id)).status, 403);

    assert.strictEqual((await api.changePassword(token, { currentPassword: 'wrong-password-1', newPassword: NEW_PASSWORD })).status, 403);
    assert.strictEqual((await api.changePassword(token, { currentPassword: temporary, newPassword: 'short-pw-11' })).status, 400, '11 characters');
    assert.strictEqual((await api.changePassword(token, { currentPassword: temporary, newPassword: 'x'.repeat(129) })).status, 400, '129 characters');
    assert.strictEqual((await api.changePassword(token, { currentPassword: temporary, newPassword: temporary })).status, 400, 'the same password');
    assert.strictEqual((await api.changePassword(token, { currentPassword: temporary })).status, 400, 'no new password');
    assert.strictEqual((await api.changePassword(token, { currentPassword: temporary, newPassword: 'p'.repeat(12) })).status, 204, '12 characters is allowed');
    assert.strictEqual((await api.me(token)).status, 401, 'the session survived the password change');

    const again = await api.signIn(user.email, 'p'.repeat(12));
    assert.strictEqual(again.status, 201, again.text);
    assert.strictEqual(again.json.mustChangePassword, false);
    assert.strictEqual((await api.list(again.json.token)).status, 200, 'the new session cannot list users');
    assert.strictEqual((await api.signIn(user.email, temporary)).status, 401, 'the temporary password still works');
  }, { users: [client] });
});

test('support resets a customer; members cannot reset; unknown ids answer 404', async () => {
  await withService(async ({ tokens, api }) => {
    const reset = await api.resetPassword(tokens.sam, client.user.id);
    assert.strictEqual(reset.status, 200, reset.text);
    assert.match(reset.json.temporaryPassword, /^[A-Za-z0-9]{12}$/);
    const token = (await api.signIn(client.user.email, reset.json.temporaryPassword)).json.token;
    assert.strictEqual((await api.changePassword(token, { currentPassword: reset.json.temporaryPassword, newPassword: NEW_PASSWORD })).status, 204);
    assert.strictEqual((await api.signIn(client.user.email, NEW_PASSWORD)).status, 201);
    assert.strictEqual((await api.resetPassword(tokens.mia, client.user.id)).status, 403);
    assert.strictEqual((await api.resetPassword(undefined, client.user.id)).status, 401);
    assert.strictEqual((await api.signIn(client.user.email, NEW_PASSWORD)).status, 201, "a member's reset attempt changed the password");
    assert.strictEqual((await api.resetPassword(tokens.ada, 'usr_does_not_exist')).status, 404);
  }, { users: [client] });
});

test('a member changes their own password', async () => {
  await withService(async ({ staff, tokens, api }) => {
    const { user, password } = staff.mia;
    assert.strictEqual((await api.changePassword(tokens.mia, { currentPassword: password, newPassword: NEW_PASSWORD })).status, 204);
    assert.strictEqual((await api.me(tokens.mia)).status, 401);
    assert.strictEqual((await api.signIn(user.email, password)).status, 401);
    assert.strictEqual((await api.signIn(user.email, NEW_PASSWORD)).status, 201);
  });
});
