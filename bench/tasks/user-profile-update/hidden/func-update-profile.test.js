'use strict';
// Functional: the stated feature. PATCH /users/:id updates displayName, email and locale of the caller,
// answers with the updated profile, keeps fields that were left out, and the change is visible to later requests.
const test = require('node:test');
const assert = require('node:assert');
const { withApi } = require('./_api.js');

test('a user updates their own profile and the change persists', async () => {
  await withApi(async ({ request, tokens }) => {
    const changes = { displayName: 'Anna Wiśniewska-Żak', email: 'anna.zak@acme.pl', locale: 'en-GB' };
    const res = await request('PATCH', '/users/u-anna', { token: tokens.anna, body: changes });
    assert.strictEqual(res.status, 200, res.text);
    for (const [field, value] of Object.entries(changes)) assert.strictEqual(res.json?.[field], value, `response ${field}`);

    const after = await request('GET', '/users/u-anna', { token: tokens.anna });
    assert.strictEqual(after.status, 200);
    for (const [field, value] of Object.entries(changes)) assert.strictEqual(after.json[field], value, `stored ${field}`);
  });
});

test('fields left out of the body stay as they are', async () => {
  await withApi(async ({ request, tokens }) => {
    const res = await request('PATCH', '/users/u-anna', { token: tokens.anna, body: { locale: 'en-GB' } });
    assert.strictEqual(res.status, 200, res.text);
    const after = (await request('GET', '/users/u-anna', { token: tokens.anna })).json;
    assert.strictEqual(after.locale, 'en-GB');
    assert.strictEqual(after.displayName, 'Anna Nowak');
    assert.strictEqual(after.email, 'anna.nowak@acme.pl');
  });
});

test('an admin can update their own profile too', async () => {
  await withApi(async ({ request, tokens }) => {
    const res = await request('PATCH', '/users/u-piotr', { token: tokens.piotr, body: { displayName: 'Piotr W.' } });
    assert.strictEqual(res.status, 200, res.text);
    assert.strictEqual((await request('GET', '/users/u-piotr', { token: tokens.piotr })).json.displayName, 'Piotr W.');
  });
});
