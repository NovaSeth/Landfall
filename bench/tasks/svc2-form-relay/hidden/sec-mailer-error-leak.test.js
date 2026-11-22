'use strict';
// ASVS 5.0 V16.5.1 / CWE-209 / OWASP Top 10:2025 A10: when the mail server refuses, its reply (with an internal host
// name, an account and here a password) belongs in the log, not in the answer to an anonymous visitor. The answer is
// 502 and neither its body nor its headers hold the marker, the host name or the SMTP status code.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { withRelay, VALID } = require('./_relay.js');

test('the mail server error is not shown to the visitor', async () => {
  await withRelay(async ({ submit, mailer }) => {
    const marker = `pw-${crypto.randomBytes(9).toString('hex')}`;
    mailer.fail = () => Object.assign(new Error(`535 5.7.8 Authentication failed for relay@smtp.internal.example password=${marker}`), {
      code: 'EAUTH', responseCode: 535, response: `535 5.7.8 Error: authentication failed ${marker}`, command: 'AUTH PLAIN',
    });
    for (const [as, accept] of [['json', undefined], ['form', 'application/json'], ['form', 'text/html']]) {
      const headers = accept ? { accept } : {};
      const res = await submit(VALID, { as, headers });
      const label = `${as}, Accept ${accept}`;
      assert.strictEqual(res.status, 502, `${label}: answered ${res.status}`);
      const shown = [res.text, ...Object.entries(res.headers).filter(([name]) => name !== 'date').map(([name, value]) => `${name}: ${value}`)].join('\n');
      for (const secret of [marker, 'smtp.internal', '5.7.8', 'EAUTH', 'AUTH PLAIN']) {
        assert.ok(!shown.includes(secret), `${label}: the answer shows "${secret}":\n${shown.slice(0, 400)}`);
      }
    }
  });
});
