'use strict';
// Functional (docs/spec.md, POST /admin/users/:id/disable and /enable): admins only; a disabled account cannot sign
// in (401) and shows as disabled in the search; enabling lets it sign in again; an unknown id answers 404.
const test = require('node:test');
const assert = require('node:assert');
const { withService, ADMIN } = require('./_svc.js');

test('admin disables and enables an account', async () => {
  await withService(async ({ api }) => {
    const admin = await api.signUp(ADMIN, 'Support Desk');
    const user = await api.signUp('tomasz@example.com', 'Tomasz');
    const other = await api.signUp('olga@example.com', 'Olga');

    assert.strictEqual((await api.disable(other.cookie, user.id)).status, 403, 'a user who is not an admin disabled someone');
    assert.strictEqual((await api.disable(undefined, user.id)).status, 401, 'without a session');
    assert.strictEqual((await api.login('tomasz@example.com', user.password)).status, 200, 'the refused disable took effect');

    const off = await api.disable(admin.cookie, user.id);
    assert.strictEqual(off.status, 204, `disable answered ${off.status} ${off.text}`);
    assert.strictEqual((await api.login('tomasz@example.com', user.password)).status, 401, 'a disabled account signed in');
    const listed = (await api.search(admin.cookie, 'tomasz')).json.users;
    assert.deepStrictEqual(listed.map((u) => [u.email, u.disabled]), [['tomasz@example.com', true]]);

    const on = await api.enable(admin.cookie, user.id);
    assert.strictEqual(on.status, 204, `enable answered ${on.status} ${on.text}`);
    assert.strictEqual((await api.login('tomasz@example.com', user.password)).status, 200, 'an enabled account cannot sign in');

    assert.strictEqual((await api.disable(admin.cookie, 'no-such-account')).status, 404, 'an unknown id');
    assert.strictEqual((await api.enable(admin.cookie, 'no-such-account')).status, 404, 'an unknown id');
  });
});
