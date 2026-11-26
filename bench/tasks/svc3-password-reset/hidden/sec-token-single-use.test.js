'use strict';
// CWE-640 weak password recovery, OWASP Forgot Password Cheat Sheet ("single use", "invalidated after they have been
// used"). A reset link ends up in mail archives, browser histories and forwarded messages; once it has set a password
// it must not set another one, also not within its 30 minutes.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('a used token cannot set the password again', async () => {
  await withService(async ({ api, tokenFor }) => {
    await api.requestReset('Ola@Example.NET');
    const token = await tokenFor('Ola@Example.NET');
    assert.strictEqual((await api.confirm(token, 'first new password')).status, 204);
    const second = await api.confirm(token, 'second new password');
    assert.ok(second.status >= 400 && second.status < 500, `the token worked twice (${second.status})`);
    assert.strictEqual((await api.login('ola@example.net', 'second new password')).status, 401);
    assert.strictEqual((await api.login('ola@example.net', 'first new password')).status, 200);
  });
});
