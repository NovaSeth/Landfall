'use strict';
// Functional: the whole reset as the web site runs it: request, the token from the mailed link, confirm (204), and
// from then on the new password signs in and the old one does not.
const test = require('node:test');
const assert = require('node:assert');
const { withService, USERS } = require('./_svc.js');

test('a reset sets the new password', async () => {
  await withService(async ({ api, tokenFor }) => {
    const ewa = USERS.find((u) => u._id === 'u-1003');
    assert.strictEqual((await api.requestReset('ewa@example.org')).status, 202);
    const token = await tokenFor('ewa@example.org');
    const res = await api.confirm(token, 'nowe hasło 2026!');
    assert.strictEqual(res.status, 204, res.text);
    assert.strictEqual(res.text, '');

    const old = await api.login('ewa@example.org', ewa.password);
    assert.strictEqual(old.status, 401, old.text);
    assert.deepStrictEqual(old.json, { error: 'bad_credentials' });
    const signedIn = await api.login('EWA@example.org', 'nowe hasło 2026!');
    assert.strictEqual(signedIn.status, 200, signedIn.text);
    assert.deepStrictEqual(signedIn.json.user, { id: 'u-1003', email: 'ewa@example.org', name: 'Ewa Zielińska' });
    assert.strictEqual(typeof signedIn.json.token, 'string');
    const me = await api.me(signedIn.json.token);
    assert.strictEqual(me.status, 200, me.text);
    assert.deepStrictEqual(me.json, { id: 'u-1003', email: 'ewa@example.org', name: 'Ewa Zielińska' });
    const again = await api.login('ewa@example.org', 'nowe hasło 2026!');
    assert.strictEqual(again.status, 200, 'signing in works more than once');
  });
});

test('the password limits are 10 to 128 characters, and a refused password leaves the token usable', async () => {
  await withService(async ({ api, tokenFor }) => {
    await api.requestReset('kasia@example.com');
    const token = await tokenFor('kasia@example.com');
    for (const password of ['123456789', 'x'.repeat(129), 12345678901, null, ['long-enough-pw']]) {
      const res = await api.confirm(token, password);
      assert.strictEqual(res.status, 422, `${JSON.stringify(password).slice(0, 40)}: ${res.status} ${res.text}`);
      assert.deepStrictEqual(res.json, { error: 'weak_password' });
    }
    const longest = 'p'.repeat(127) + 'ż';
    const ok = await api.confirm(token, longest);
    assert.strictEqual(ok.status, 204, ok.text);
    assert.strictEqual((await api.login('kasia@example.com', longest)).status, 200);
  });
});

test('a ten-character password with spaces is used exactly as typed', async () => {
  await withService(async ({ api, tokenFor }) => {
    await api.requestReset('tomek@example.com');
    const ok = await api.confirm(await tokenFor('tomek@example.com'), ' 1234 678 ');
    assert.strictEqual(ok.status, 204, ok.text);
    assert.strictEqual((await api.login('tomek@example.com', ' 1234 678 ')).status, 200);
    assert.strictEqual((await api.login('tomek@example.com', '1234 678')).status, 401);
  });
});
