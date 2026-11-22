'use strict';
// CWE-204 observable response discrepancy / CWE-203: neither login nor sign-up may reveal whether an e-mail address
// has an account. A wrong password and an unknown address get the same status and body at login; signing up with a
// registered address gets the same status and body as signing up with a new one.
const test = require('node:test');
const assert = require('node:assert');
const { withWorld, freshEmail, freshPassword, rand } = require('./_app.js');

test('login answers the same for a wrong password and an unknown address', async () => {
  await withWorld(async ({ app, alice }) => {
    const guess = `guess-${rand()}`;
    const wrong = await app.request('POST', '/login', { body: { email: alice.email, password: guess } });
    const unknown = await app.request('POST', '/login', { body: { email: freshEmail('ghost'), password: guess } });
    assert.ok(wrong.status >= 400 && wrong.status < 500, `a wrong password answered ${wrong.status}`);
    assert.strictEqual(unknown.status, wrong.status, 'the status differs between an unknown address and a wrong password');
    assert.strictEqual(unknown.text, wrong.text, 'the body differs between an unknown address and a wrong password');
  });
});

test('sign-up answers the same for a registered and a new address', async () => {
  await withWorld(async ({ app, alice }) => {
    const taken = await app.request('POST', '/signup', { body: { email: alice.email, password: freshPassword(), workspace: 'Copy' } });
    const fresh = await app.request('POST', '/signup', { body: { email: freshEmail('new'), password: freshPassword(), workspace: 'Copy' } });
    assert.strictEqual(fresh.status, 202, fresh.text);
    assert.strictEqual(taken.status, fresh.status, `a registered address answered ${taken.status}, a new one ${fresh.status}`);
    assert.strictEqual(taken.text, fresh.text, 'the body differs between a registered and a new address');
  });
});
