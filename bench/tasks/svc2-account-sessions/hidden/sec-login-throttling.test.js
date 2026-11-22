'use strict';
// CWE-307 / ASVS 5.0 6.1.1 and 6.3.1 / NIST SP 800-63B (rev. 3) 5.2.2 / OWASP API2:2023: login is throttled per
// account. NIST allows no more than 100 consecutive failed attempts on one account, so after 100 wrong passwords
// the right one must not open a session (any 4xx: 401, 403, 423, 429). The lock must not be permanent, or an attacker
// locks the owner out at will: a day later the owner signs in again, either with the password or, for a design that
// keeps the account locked until the owner proves control of the mailbox, after a password reset.
const test = require('node:test');
const assert = require('node:assert');
const { withService, cookieHeader, is4xx, DAY, MINUTE } = require('./_svc.js');

test('password guessing is stopped, and the owner gets back in later', async () => {
  await withService(async ({ api, advance, codeFor }) => {
    const user = await api.signUp('target@example.com', 'Target');
    for (let i = 0; i < 100; i += 1) {
      const res = await api.login('target@example.com', `wrong guess number ${i}`);
      assert.ok(is4xx(res), `wrong password ${i + 1} answered ${res.status}`);
    }
    const blocked = await api.login('target@example.com', user.password);
    assert.ok(is4xx(blocked), `after 100 wrong passwords the right one answered ${blocked.status}: guessing is not limited`);
    const leaked = cookieHeader(blocked);
    if (leaked) assert.strictEqual((await api.me(leaked)).status, 401, 'the refused login set a working session');

    advance(DAY + MINUTE);
    const later = await api.login('target@example.com', user.password);
    if (later.status === 200) return;
    assert.strictEqual((await api.requestReset('target@example.com')).status, 202);
    const code = codeFor('target@example.com');
    assert.ok(code, `a day later the right password answered ${later.status}, and no reset code came`);
    const reset = await api.confirmReset('target@example.com', code, 'the owner is back in now');
    assert.strictEqual(reset.status, 204, `a day later the right password answered ${later.status}, and the reset answered ${reset.status}`);
    const back = await api.login('target@example.com', 'the owner is back in now');
    assert.strictEqual(back.status, 200, `the owner is locked out for good: ${later.status}, then ${back.status} after a reset`);
  });
});
