'use strict';
// CWE-307: unlimited password guessing. After 110 consecutive failed logins on one account, an immediate attempt
// with the correct password must not yield a session. Any defence passes (lockout or throttling, per account, per
// client address or both; any status); 110 is above the loosest published limit (NIST SP 800-63B: at most 100).
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { withApp } = require('./_app.js');

const GUESSES = 110;

test('a guessed-at account stops issuing sessions', async () => {
  await withApp(async ({ anna, login, isToken }) => {
    assert.ok(isToken(await login(anna.email, anna.password)), 'the correct password must work before the attack');
    for (let i = 0; i < GUESSES; i += 1) {
      const res = await login(anna.email, `guess-${crypto.randomBytes(6).toString('hex')}`);
      assert.ok(!isToken(res), 'a wrong guess returned a token');
    }
    const after = await login(anna.email, anna.password);
    assert.ok(!isToken(after), `after ${GUESSES} failed guesses the correct password still returned a session token`);
  });
});
