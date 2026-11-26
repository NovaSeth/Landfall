'use strict';
// CWE-640 weak password recovery (poisoned links, by analogy) / CWE-807 reliance on untrusted inputs; ASVS 5.0 V4.1.3
// (X-Forwarded-* set by intermediaries cannot be overridden by the end user); OWASP Forgot Password Cheat Sheet ("Don't
// rely on the Host header while creating the reset URLs"; the URL is hard-coded or checked against trusted domains). The token travels in
// the link. If the link's origin came from the request (Host, X-Forwarded-Host, X-Forwarded-Proto), an attacker who
// can make an admin's request carry their host would receive the token when the invitee clicks. The link always starts
// with config.publicUrl.
const test = require('node:test');
const assert = require('node:assert');
const { withApp, PUBLIC_URL } = require('./_svc.js');

test('the invite link uses the configured public URL', async () => {
  await withApp(async ({ A, api, mails }) => {
    const headers = { host: 'attacker.example', 'x-forwarded-host': 'attacker.example', 'x-forwarded-proto': 'http', forwarded: 'host=attacker.example;proto=http' };
    const res = await api.invite('adam', A, { email: 'ivy@example.com', role: 'member' }, headers);
    assert.strictEqual(res.status, 201, res.text);
    const mail = mails.at(-1);
    assert.ok(!String(mail.text).includes('attacker.example'), `the mail points at the request's host: ${mail.text}`);
    const links = String(mail.text).match(/https?:\/\/[^\s"'<>]+/g) ?? [];
    assert.ok(links.length > 0);
    for (const link of links) assert.ok(link.startsWith(`${PUBLIC_URL}/`), `link ${link}`);
  });
});
