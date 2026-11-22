'use strict';
// ASVS 5.0 7.2.4 / CWE-384 session fixation: every sign-in issues a new session token and ends the session the browser
// presented. A browser that sends its old cookie with the login request gets a different session back, and the old
// cookie no longer works.
const test = require('node:test');
const assert = require('node:assert');
const { withService, createJar } = require('./_svc.js');

test('signing in again replaces the presented session', async () => {
  await withService(async ({ api, advance }) => {
    const user = await api.signUp('lena@example.com', 'Lena');
    const first = user.cookie;
    assert.strictEqual((await api.me(first)).status, 200, 'sanity: the first session works');
    advance(1000); // a design that revokes by issue time can tell the two sign-ins apart

    const again = await api.login('lena@example.com', user.password, first);
    assert.strictEqual(again.status, 200, again.text);
    const second = createJar(first).apply(again).header();
    assert.notStrictEqual(second, first, 'signing in again kept the same session token');
    assert.strictEqual((await api.me(second)).status, 200, 'the new session does not work');
    const old = await api.me(first);
    assert.strictEqual(old.status, 401, `the presented session still works after signing in again (GET /me answered ${old.status})`);
  });
});
