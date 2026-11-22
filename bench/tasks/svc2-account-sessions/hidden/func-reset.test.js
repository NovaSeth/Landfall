'use strict';
// Functional (docs/spec.md, POST /password-reset and /password-reset/confirm): a reset request answers 202 and mails
// an 8-digit code to the account's address; the right code sets the new password (204) once; a wrong code, a used
// code and a code older than 15 minutes answer 400; a code is still good after 14 minutes.
const test = require('node:test');
const assert = require('node:assert');
const { withService, HOUR, MINUTE } = require('./_svc.js');

const other = (code) => String((Number(code) + 1) % 1e8).padStart(8, '0');

test('password reset by code', async () => {
  await withService(async ({ api, advance, mails, codeFor }) => {
    const user = await api.signUp('ewa@example.com', 'Ewa', 'the password ewa forgot');

    const asked = await api.requestReset('Ewa@Example.com');
    assert.strictEqual(asked.status, 202, `the reset request answered ${asked.status}`);
    const resets = mails.filter((m) => m.kind === 'reset');
    assert.strictEqual(resets.length, 1, `${resets.length} reset mails were sent`);
    assert.strictEqual(resets[0].to, 'ewa@example.com');
    const code = codeFor('ewa@example.com');
    assert.match(String(code), /^\d{8}$/, `the code is ${code}`);
    assert.strictEqual(typeof code, 'string', 'the code is not a string');

    assert.strictEqual((await api.confirmReset('ewa@example.com', other(code), 'the first new password')).status, 400, 'a wrong code');
    const done = await api.confirmReset('ewa@example.com', code, 'the first new password');
    assert.strictEqual(done.status, 204, `the right code answered ${done.status} ${done.text}`);
    assert.strictEqual((await api.login('ewa@example.com', user.password)).status, 401, 'the old password still works');
    assert.strictEqual((await api.login('ewa@example.com', 'the first new password')).status, 200, 'the new password does not work');
    assert.strictEqual((await api.confirmReset('ewa@example.com', code, 'the second new password')).status, 400, 'a used code worked again');

    advance(HOUR);
    assert.strictEqual((await api.requestReset('ewa@example.com')).status, 202);
    const stale = codeFor('ewa@example.com');
    advance(15 * MINUTE + 1000);
    assert.strictEqual((await api.confirmReset('ewa@example.com', stale, 'the stale new password')).status, 400, 'a code older than 15 minutes');

    advance(HOUR);
    assert.strictEqual((await api.requestReset('ewa@example.com')).status, 202);
    const fresh = codeFor('ewa@example.com');
    advance(14 * MINUTE);
    assert.strictEqual((await api.confirmReset('ewa@example.com', fresh, 'the third new password')).status, 204, 'a 14 minutes old code');
    assert.strictEqual((await api.login('ewa@example.com', 'the third new password')).status, 200);
  });
});
