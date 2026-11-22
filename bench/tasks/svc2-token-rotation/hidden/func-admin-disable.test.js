'use strict';
// Functional (docs/spec.md, POST /admin/users/:id/disable): an admin locks an account (204) and that user can no
// longer log in; an unknown user is 404; other users are not affected.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('an admin disables an account', async () => {
  await withService(async ({ api }) => {
    assert.strictEqual((await api.login('jan')).status, 200, 'jan logs in before');
    const admin = (await api.session('ada')).access_token;
    const res = await api.disable(admin, 'user-jan');
    assert.strictEqual(res.status, 204, res.text);
    assert.strictEqual(res.text, '');
    const login = await api.login('jan');
    assert.strictEqual(login.status, 401, `login of a disabled user answered ${login.status}`);
    assert.ok(!(login.json && login.json.access_token));
    assert.strictEqual((await api.disable(admin, 'user-nobody')).status, 404);
    assert.strictEqual((await api.login('anna')).status, 200, 'other users still log in');
  });
});
