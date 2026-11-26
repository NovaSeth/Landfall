'use strict';
// CWE-312 cleartext storage of sensitive information, CWE-532 insertion of sensitive information into log files;
// ASVS 5.0 V16.2.5 (credentials not logged; tokens only hashed or masked); OWASP Forgot Password Cheat Sheet (mailed
// tokens "stored in a secure manner"); V11.4.1 (approved hashes, as lib/secrets.js digestOf). An invite token is a
// credential to join a workspace. Like personal access tokens (docs/tokens.md), it never reaches the store or the logs
// in readable form: neither the token, nor the link that carries it.
const test = require('node:test');
const assert = require('node:assert');
const { withApp } = require('./_svc.js');

test('invite tokens are not stored or logged', async () => {
  await withApp(async ({ A, api, writes, logs }) => {
    const tokens = [];
    for (const email of ['ivy@example.com', 'ian@example.com']) tokens.push((await api.invited('adam', A, email, 'member')).token);
    assert.ok(tokens.every((t) => typeof t === 'string' && t.length >= 16), `tokens ${JSON.stringify(tokens)}`);
    assert.ok((await api.accept('ivy', tokens[0])).status < 300, 'the invite could not be accepted');
    await api.invites('adam', A);

    const stored = writes.join('\n');
    const logged = JSON.stringify(logs);
    for (const token of tokens) {
      for (const form of [token, encodeURIComponent(token)]) {
        assert.ok(!stored.includes(form), 'an invite token was written to the store');
        assert.ok(!logged.includes(form), 'an invite token was logged');
      }
    }
  });
});
