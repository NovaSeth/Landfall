'use strict';
// Functional: the error answers of the address change and of both confirmation routes, as the specification states.
const test = require('node:test');
const assert = require('node:assert');
const { withApp } = require('./_app.js');

const is4xx = (status) => status >= 400 && status < 500;

test('address change errors', async () => {
  await withApp(async ({ anna, jan, api, call, signIn }) => {
    assert.strictEqual((await api.changeEmail(undefined, 'jan.nowy@example.pl')).status, 401);
    const session = await signIn(jan.email);
    assert.strictEqual((await api.changeEmail(session, anna.email)).status, 409);
    assert.strictEqual((await api.changeEmail(session, jan.email)).status, 409);
    assert.strictEqual((await api.changeEmail(session, 'not-an-address')).status, 400);
    assert.strictEqual((await api.changeEmail(session, '')).status, 400);
    assert.strictEqual((await call('POST', '/account/email', { headers: { authorization: `Bearer ${session}` }, body: {} })).status, 400);
  });
});

test('invalid confirmation and sign-in tokens are refused', async () => {
  await withApp(async ({ api, call }) => {
    assert.ok(is4xx((await api.confirmEmail('x'.repeat(43))).status));
    assert.ok(is4xx((await api.confirm('x'.repeat(43))).status));
    assert.ok(is4xx((await call('GET', '/auth/confirm')).status));
    assert.ok(is4xx((await call('GET', '/account/email/confirm')).status));
    assert.strictEqual((await call('GET', '/nope')).status, 404);
  });
});
