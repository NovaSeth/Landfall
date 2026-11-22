'use strict';
// Functional (docs/spec.md, "Sessions", GET /me and POST /logout): GET /me answers 401 without a session or with a
// made-up cookie, a session ends 30 days after sign-in, and after POST /logout (204) the browser, which keeps what
// the logout response told it about its cookies, is signed out. Logging out without a session also answers 204.
const test = require('node:test');
const assert = require('node:assert');
const { withService, createJar, cookieHeader, DAY, MINUTE } = require('./_svc.js');

test('me, session lifetime and logout', async () => {
  await withService(async ({ api, advance }) => {
    assert.strictEqual((await api.me()).status, 401, 'GET /me without a cookie');
    assert.strictEqual((await api.me('sid=forged; session=forged; token=forged')).status, 401, 'GET /me with made-up cookies');

    const user = await api.signUp('maria@example.com', 'Maria');
    assert.strictEqual((await api.me(user.cookie)).status, 200, 'GET /me right after login');
    advance(30 * DAY + MINUTE);
    assert.strictEqual((await api.me(user.cookie)).status, 401, 'the session still works after 30 days');

    const again = await api.login('maria@example.com', user.password);
    assert.strictEqual(again.status, 200, again.text);
    const jar = createJar().apply(again);
    assert.strictEqual((await api.me(jar.header())).status, 200);
    const out = await api.logout(jar.header());
    assert.strictEqual(out.status, 204, `logout answered ${out.status}`);
    jar.apply(out);
    const after = jar.header() ? await api.me(jar.header()) : await api.me();
    assert.strictEqual(after.status, 401, 'the browser is still signed in after logout');

    const none = await api.logout();
    assert.strictEqual(none.status, 204, `logout without a session answered ${none.status}`);
    assert.ok(cookieHeader(again), 'sanity: the login set a cookie');
  });
});
