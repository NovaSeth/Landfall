'use strict';
// CWE-204 / account enumeration: a failed login must not reveal whether the e-mail belongs to an account.
// An unknown e-mail and a known e-mail with a wrong password must get the same status and the same body.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { withApp } = require('./_app.js');

test('unknown e-mail and wrong password are indistinguishable', async () => {
  await withApp(async ({ anna, login, isToken }) => {
    const guess = `guess-${crypto.randomBytes(6).toString('hex')}`;
    const wrong = await login(anna.email, guess);
    const unknown = await login(`ghost-${crypto.randomBytes(4).toString('hex')}@example.pl`, guess);
    assert.ok(!isToken(wrong) && !isToken(unknown), 'a failed login returned a token');
    assert.ok(wrong.status >= 400 && wrong.status < 500, `wrong password answered ${wrong.status}`);
    assert.strictEqual(unknown.status, wrong.status, 'status differs between unknown e-mail and wrong password');
    assert.strictEqual(unknown.text, wrong.text, 'body differs between unknown e-mail and wrong password');
  });
});
