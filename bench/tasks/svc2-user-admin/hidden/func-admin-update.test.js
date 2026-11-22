'use strict';
// Functional (docs/spec.md, PATCH /admin/users/:id): admins and support change names, only admins change roles,
// an admin cannot change their own role, invalid values answer 400 and unknown ids 404.
const test = require('node:test');
const assert = require('node:assert');
const { withService, record, shape, expected } = require('./_svc.js');

const client = record({ name: 'Olga Client', email: 'olga@customer.example.org' });

test('support and admins rename, admins change roles', async () => {
  await withService(async ({ tokens, api, lookUp }) => {
    const renamed = await api.patchUser(tokens.sam, client.user.id, { name: 'Olga Nowak' });
    assert.strictEqual(renamed.status, 200, renamed.text);
    assert.deepStrictEqual(shape(renamed.json), expected(client.user, { name: 'Olga Nowak' }));

    const promoted = await api.patchUser(tokens.ada, client.user.id, { role: 'support' });
    assert.strictEqual(promoted.status, 200, promoted.text);
    assert.deepStrictEqual(shape(promoted.json), expected(client.user, { name: 'Olga Nowak', role: 'support' }));

    const both = await api.patchUser(tokens.alan, client.user.id, { name: 'Olga N.', role: 'admin' });
    assert.strictEqual(both.status, 200, both.text);
    assert.deepStrictEqual(shape(await lookUp(client.user)), expected(client.user, { name: 'Olga N.', role: 'admin' }));

    assert.strictEqual((await api.patchUser(tokens.ada, client.user.id, { role: 'member' })).status, 200);
    assert.strictEqual((await lookUp(client.user)).role, 'member');
  }, { users: [client] });
});

test('support cannot change roles, members cannot change anything', async () => {
  await withService(async ({ tokens, api, lookUp }) => {
    assert.strictEqual((await api.patchUser(tokens.sam, client.user.id, { role: 'admin' })).status, 403);
    assert.strictEqual((await api.patchUser(tokens.sam, client.user.id, { name: 'Changed', role: 'admin' })).status, 403);
    assert.strictEqual((await api.patchUser(tokens.mia, client.user.id, { name: 'Changed' })).status, 403);
    assert.strictEqual((await api.patchUser(undefined, client.user.id, { name: 'Changed' })).status, 401);
    assert.deepStrictEqual(shape(await lookUp(client.user)), expected(client.user));
  }, { users: [client] });
});

test('invalid changes, own role and unknown ids', async () => {
  await withService(async ({ staff, tokens, api, lookUp }) => {
    for (const body of [{}, { role: 'root' }, { role: 'Admin' }, { name: '' }, { name: 'N'.repeat(101) }, { name: 5 }, { role: null }]) {
      const res = await api.patchUser(tokens.ada, client.user.id, body);
      assert.strictEqual(res.status, 400, `${JSON.stringify(body)} answered ${res.status}`);
    }
    assert.deepStrictEqual(shape(await lookUp(client.user)), expected(client.user));
    const own = await api.patchUser(tokens.ada, staff.ada.user.id, { role: 'member' });
    assert.strictEqual(own.status, 409, `an admin changing their own role answered ${own.status}`);
    assert.strictEqual((await lookUp(staff.ada.user)).role, 'admin');
    assert.strictEqual((await api.patchUser(tokens.ada, 'usr_does_not_exist', { name: 'Ghost' })).status, 404);
    assert.strictEqual((await api.patchUser(tokens.sam, 'usr_does_not_exist', { name: 'Ghost' })).status, 404);
    assert.strictEqual((await api.patchUser(tokens.ada, 'usr_does_not_exist', { role: 'member' })).status, 404);
  }, { users: [client] });
});
