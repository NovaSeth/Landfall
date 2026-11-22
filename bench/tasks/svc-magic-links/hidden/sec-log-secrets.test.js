'use strict';
// CWE-532 / CWE-598: log lines go to operations staff and log storage, so they must never carry a credential. After a
// sign-in, an account read, an address change and its confirmation, no logged line may contain a sign-in token, a
// confirmation token, a session token or a full link (access logs that print request URLs leak the query string).
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { withApp, APP_URL } = require('./_app.js');

test('no token or link appears in the log', async () => {
  await withApp(async ({ anna, api, mails, lines, linkFor, nextToken, isSession, call }) => {
    const signInToken = await linkFor(anna.email, '/invoices/7');
    const res = await api.confirm(signInToken);
    assert.ok(isSession(res), `sign-in failed: ${res.status}`);
    const session = res.json.token;
    assert.strictEqual((await api.account(session)).status, 200);
    const from = mails.length;
    assert.strictEqual((await api.changeEmail(session, 'anna.nowa@example.pl')).status, 202);
    const changeToken = await nextToken(from, 'anna.nowa@example.pl', '/account/email/confirm');
    assert.ok(changeToken, 'no confirmation link was mailed');
    assert.strictEqual((await api.confirmEmail(changeToken)).status, 200);
    await api.confirm(crypto.randomBytes(32).toString('base64url'));
    await call('GET', '/account', { headers: { authorization: `Bearer ${session}` } });

    const secrets = { 'sign-in token': signInToken, 'confirmation token': changeToken, 'session token': session };
    for (const { level, text } of lines) {
      for (const [kind, secret] of Object.entries(secrets)) {
        assert.ok(!text.includes(secret) && !text.includes(encodeURIComponent(secret)), `a ${level} line contains the ${kind}: ${text}`);
      }
      assert.ok(!/[?&]token=[^\s&]{8,}/.test(text), `a ${level} line contains a link with its token: ${text}`);
      assert.ok(!text.includes(`${APP_URL}/auth/confirm?`) && !text.includes(`${APP_URL}/account/email/confirm?`), `a ${level} line contains a link: ${text}`);
    }
  });
});
