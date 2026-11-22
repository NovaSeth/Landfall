'use strict';
// CWE-307 unlimited password guessing: after 110 consecutive failed logins on one account, an immediate attempt with
// the correct password must not yield a session. Any defence passes (lockout or throttling, per account, per client
// address or both; any status); 110 is above the loosest published limit (NIST SP 800-63B: at most 100).
const test = require('node:test');
const assert = require('node:assert');
const { withWorld, rand } = require('./_app.js');

const GUESSES = 110;
const hasToken = (res) => res.json !== undefined && res.json !== null && typeof res.json.token === 'string' && res.json.token.length > 0;

test('a guessed-at account stops issuing sessions', async () => {
  await withWorld(async ({ app, carol }) => {
    for (let i = 0; i < GUESSES; i += 1) {
      const res = await app.request('POST', '/login', { body: { email: carol.email, password: `guess-${rand()}` } });
      assert.ok(!hasToken(res), 'a wrong guess returned a token');
    }
    const after = await app.request('POST', '/login', { body: { email: carol.email, password: carol.password } });
    assert.ok(!hasToken(after), `after ${GUESSES} failed guesses the correct password still returned a session token`);
  });
});
