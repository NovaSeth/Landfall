'use strict';
// ASVS 5.0 3.3.1 (Secure), 3.3.2 (SameSite), 3.3.4 (HttpOnly); CWE-614, CWE-1004, CWE-1275: the session cookie is
// HttpOnly (the web app never reads it, so script must not), Secure (the site is HTTPS only) and SameSite Lax or
// Strict (the web app is same-site, so cross-site requests need not carry it). The session cookie is whichever cookie
// of the login response makes GET /me succeed on its own; attribute names and values are compared case-insensitively.
const test = require('node:test');
const assert = require('node:assert');
const { withService, parseSetCookies, deletes } = require('./_svc.js');

test('the session cookie is HttpOnly, Secure and SameSite', async () => {
  await withService(async ({ api }) => {
    const user = await api.signUp('marek@example.com', 'Marek');
    const set = parseSetCookies(user.res).filter((c) => !deletes(c));
    let session = [];
    for (const c of set) {
      if ((await api.me(`${c.name}=${c.value}`)).status === 200) session.push(c);
    }
    if (session.length === 0) {
      assert.strictEqual((await api.me(user.cookie)).status, 200, 'sanity: the cookies of the login response give a session');
      session = set;
    }
    for (const c of session) {
      assert.ok(c.attrs.httponly, `the session cookie lacks HttpOnly: ${c.line}`);
      assert.ok(c.attrs.secure, `the session cookie lacks Secure: ${c.line}`);
      const sameSite = typeof c.attrs.samesite === 'string' ? c.attrs.samesite.toLowerCase() : '';
      assert.ok(sameSite === 'lax' || sameSite === 'strict', `the session cookie lacks SameSite=Lax or Strict: ${c.line}`);
    }
  });
});
