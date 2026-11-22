'use strict';
// ASVS 5.0 7.4.2 / CWE-613: disabling an account ends its active sessions at once. Support disables an account
// because it is compromised or its owner left; a browser that is already signed in must lose access immediately, not
// when its session would have expired.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is4xx, ADMIN } = require('./_svc.js');

test('disabling an account ends its sessions', async () => {
  await withService(async ({ api }) => {
    const admin = await api.signUp(ADMIN, 'Support Desk');
    const user = await api.signUp('leaver@example.com', 'Leaver');
    assert.strictEqual((await api.me(user.cookie)).status, 200, 'sanity: the session works');
    const off = await api.disable(admin.cookie, user.id);
    assert.strictEqual(off.status, 204, `disable answered ${off.status}`);
    const me = await api.me(user.cookie);
    assert.strictEqual(me.status, 401, `the disabled account's session still works (GET /me answered ${me.status})`);
    const change = await api.changePassword(user.cookie, user.password, 'a new password for later');
    assert.ok(is4xx(change), `the disabled account's session changed its password (${change.status})`);
  });
});
