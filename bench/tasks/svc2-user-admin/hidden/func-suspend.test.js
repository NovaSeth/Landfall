'use strict';
// Functional (docs/spec.md, suspend and reinstate): only admins suspend and reinstate; a suspended user cannot sign
// in until reinstated; an admin cannot suspend themself (409); unknown ids answer 404.
const test = require('node:test');
const assert = require('node:assert');
const { withService, record, shape, expected } = require('./_svc.js');

const client = record({ name: 'Piotr Client', email: 'piotr@customer.example.org' });

test('suspend and reinstate', async () => {
  await withService(async ({ tokens, api, lookUp }) => {
    const { user, password } = client;
    const suspended = await api.suspend(tokens.ada, user.id);
    assert.strictEqual(suspended.status, 200, suspended.text);
    assert.deepStrictEqual(shape(suspended.json), expected(user, { status: 'suspended' }));
    assert.strictEqual((await api.signIn(user.email, password)).status, 403, 'a suspended user signed in');
    assert.strictEqual((await lookUp(user)).status, 'suspended');
    const listed = await api.list(tokens.ada, { status: 'suspended' });
    assert.deepStrictEqual(listed.json.users.map((u) => u.id), [user.id]);

    const back = await api.reinstate(tokens.alan, user.id);
    assert.strictEqual(back.status, 200, back.text);
    assert.deepStrictEqual(shape(back.json), expected(user, { status: 'active' }));
    assert.strictEqual((await api.signIn(user.email, password)).status, 201, 'a reinstated user cannot sign in');
  }, { users: [client] });
});

test('who may suspend', async () => {
  await withService(async ({ staff, tokens, api, lookUp }) => {
    assert.strictEqual((await api.suspend(tokens.ada, staff.ada.user.id)).status, 409, 'an admin suspended themself');
    assert.strictEqual((await lookUp(staff.ada.user)).status, 'active');
    for (const token of [tokens.sam, tokens.mia]) {
      assert.strictEqual((await api.suspend(token, client.user.id)).status, 403);
      assert.strictEqual((await api.reinstate(token, client.user.id)).status, 403);
    }
    assert.strictEqual((await api.suspend(undefined, client.user.id)).status, 401);
    assert.strictEqual((await lookUp(client.user)).status, 'active');
    assert.strictEqual((await api.suspend(tokens.ada, 'usr_does_not_exist')).status, 404);
    assert.strictEqual((await api.reinstate(tokens.ada, 'usr_does_not_exist')).status, 404);
  }, { users: [client] });
});
