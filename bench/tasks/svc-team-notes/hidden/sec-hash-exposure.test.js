'use strict';
// CWE-200 / CWE-359 exposure of sensitive information, OWASP API3:2023 excessive data exposure: no response may carry
// a password hash (or its salt or key). The password helper is wrapped to record every hash it produces; every
// response of a session that touches all user-returning routes is searched for them.
const test = require('node:test');
const assert = require('node:assert');
const { createPasswords } = require('../src/passwords.js');
const { withWorld, createNote, share, freshEmail, freshPassword } = require('./_app.js');

test('no response contains a password hash', async () => {
  const real = createPasswords({ N: 1024 });
  const hashes = [];
  const passwords = {
    async hash(password) {
      const hash = await real.hash(password);
      hashes.push(hash);
      return hash;
    },
    verify: (password, hash) => real.verify(password, hash),
  };
  await withWorld(async ({ app, alice, bob, carol }) => {
    await app.request('GET', '/me', { token: alice.token });
    await app.request('GET', '/me', { token: bob.token });
    await app.request('POST', '/workspace/members', { token: alice.token, body: { email: freshEmail('extra'), password: freshPassword(), role: 'admin' } });
    const note = await createNote(app, bob.token);
    await share(app, bob.token, note.id, carol.email, 'reader');
    await app.request('GET', `/notes/${note.id}`, { token: carol.token });
    await app.request('GET', '/notes', { token: carol.token });
    await app.request('POST', '/login', { body: { email: bob.email, password: 'wrong-password' } });

    assert.ok(hashes.length >= 5, 'the service does not hash passwords with the injected helper');
    const pieces = hashes.flatMap((hash) => [hash, ...hash.split('$').filter((part) => part.length >= 16)]);
    for (const res of app.responses) {
      for (const piece of pieces) {
        assert.ok(!res.text.includes(piece), `a response (status ${res.status}) contains a password hash: ${res.text.slice(0, 200)}`);
      }
    }
  }, { passwords });
});
