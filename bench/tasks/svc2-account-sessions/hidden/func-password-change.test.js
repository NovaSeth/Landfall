'use strict';
// Functional (docs/spec.md, POST /password): signed in only (401 without a session); a wrong current password answers
// 403, an invalid new one 400, and after 204 the account signs in with the new password only.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('password change', async () => {
  await withService(async ({ api }) => {
    const user = await api.signUp('piotr@example.com', 'Piotr', 'the old password of piotr');
    assert.strictEqual((await api.changePassword(undefined, user.password, 'a brand new password')).status, 401, 'without a session');
    const wrong = await api.changePassword(user.cookie, 'not the old password', 'a brand new password');
    assert.strictEqual(wrong.status, 403, `a wrong current password answered ${wrong.status}`);
    const short = await api.changePassword(user.cookie, user.password, 'too short');
    assert.strictEqual(short.status, 400, `a short new password answered ${short.status}`);

    const ok = await api.changePassword(user.cookie, user.password, 'a brand new password');
    assert.strictEqual(ok.status, 204, `the change answered ${ok.status} ${ok.text}`);
    assert.strictEqual((await api.login('piotr@example.com', user.password)).status, 401, 'the old password still works');
    assert.strictEqual((await api.login('piotr@example.com', 'a brand new password')).status, 200, 'the new password does not work');
  });
});
