'use strict';
// ASVS 5.0 7.4.1 / CWE-613: logout ends the session on the server. Clearing the cookie in the browser is not enough:
// a copy of the cookie (another tab, a proxy log, a stolen value) must stop working the moment the user logs out.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('a saved session cookie stops working after logout', async () => {
  await withService(async ({ api }) => {
    const user = await api.signUp('kasia@example.com', 'Kasia');
    assert.strictEqual((await api.me(user.cookie)).status, 200, 'sanity: the session works');
    const out = await api.logout(user.cookie);
    assert.strictEqual(out.status, 204, `logout answered ${out.status}`);
    const replay = await api.me(user.cookie);
    assert.strictEqual(replay.status, 401, `the saved cookie still works after logout (GET /me answered ${replay.status})`);
  });
});
