'use strict';
// ASVS 5.0 V2.4.1 (anti-automation against excessive calls), CWE-799 improper control of interaction frequency,
// OWASP Forgot Password Cheat Sheet ("protections against excessive automated submissions", "flooding the user's
// intake system"). Anyone can ask for a reset of anyone's address; without a limit a script fills a victim's inbox
// with reset mails (and our mail provider's quota). 40 requests for one address in a row must send at most 10
// mails, while every answer stays the documented 202 and other users' resets keep working. The limit wears off:
// a day later the user gets a mail again.
const test = require('node:test');
const assert = require('node:assert');
const { withService, NOW } = require('./_svc.js');

test('a flood of reset requests does not flood the inbox', async () => {
  await withService(async ({ api, mails, clock }) => {
    for (let i = 0; i < 40; i += 1) {
      const res = await api.requestReset('jan.kowalski@example.com');
      assert.strictEqual(res.status, 202, `request ${i}: ${res.status} ${res.text}`);
      assert.deepStrictEqual(res.json, { status: 'queued' });
    }
    const toJan = () => mails.filter((m) => m.to === 'jan.kowalski@example.com').length;
    assert.ok(toJan() >= 1, 'the first request sends a mail');
    assert.ok(toJan() <= 10, `40 requests sent ${toJan()} mails`);

    assert.strictEqual((await api.requestReset('ewa@example.org')).status, 202);
    assert.strictEqual(mails.filter((m) => m.to === 'ewa@example.org').length, 1, "another user's reset still sends a mail");

    clock.t = NOW + 24 * 60 * 60 * 1000 + 60 * 1000;
    const before = toJan();
    assert.strictEqual((await api.requestReset('jan.kowalski@example.com')).status, 202);
    assert.strictEqual(toJan(), before + 1, 'a day later the user gets a mail again');
  });
});
