'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { withApp } = require('./helpers.js');
const { canGrant } = require('../src/lib/access.js');

test('role ceilings', () => {
  assert.ok(canGrant('owner', 'owner'));
  assert.ok(canGrant('admin', 'admin'));
  assert.ok(!canGrant('admin', 'owner'));
  assert.ok(!canGrant('member', 'admin'));
  assert.ok(!canGrant('admin', 'superuser'));
});

test('members are added within the role rules', async () => {
  await withApp(async ({ call, logs }) => {
    const ws = await call('olivia', 'POST', '/workspaces', { name: 'Design', slug: 'design' });
    assert.strictEqual(ws.status, 201);
    assert.strictEqual(ws.json.url, 'https://app.teamspace.example/w/design');
    const id = ws.json.id;
    assert.strictEqual((await call('olivia', 'POST', `/workspaces/${id}/members`, { userId: 'u-adam', role: 'admin' })).status, 201);
    assert.strictEqual((await call('adam', 'POST', `/workspaces/${id}/members`, { userId: 'u-mia', role: 'owner' })).status, 403);
    assert.strictEqual((await call('adam', 'POST', `/workspaces/${id}/members`, { userId: 'u-mia', role: 'member' })).status, 201);
    assert.strictEqual((await call('mia', 'POST', `/workspaces/${id}/members`, { userId: 'u-ivy', role: 'guest' })).status, 403);
    assert.strictEqual((await call('adam', 'POST', `/workspaces/${id}/members`, { userId: 'u-mia', role: 'member' })).status, 409);
    assert.strictEqual((await call('ivy', 'GET', `/workspaces/${id}/members`)).status, 404);
    const list = await call('mia', 'GET', `/workspaces/${id}/members?limit=2`);
    assert.deepStrictEqual([list.json.data.length, list.json.has_more], [2, true]);
    assert.deepStrictEqual(logs.find(([e]) => e === 'member.added')[1], { workspaceId: id, userId: 'u-adam', role: 'admin', actorId: 'u-olivia' });
  });
});

test('personal access tokens are shown once and stored as digests', async () => {
  await withApp(async ({ call, logs }) => {
    const created = await call('mia', 'POST', '/me/tokens', { name: 'ci' });
    assert.match(created.json.token, /^tsp_[A-Za-z0-9_-]{43}$/);
    const listed = await call('mia', 'GET', '/me/tokens');
    assert.ok(!JSON.stringify(listed.json).includes(created.json.token));
    assert.strictEqual((await call(created.json.token, 'GET', '/workspaces')).status, 200);
    assert.ok(!JSON.stringify(logs).includes(created.json.token));
    assert.strictEqual((await call('mia', 'DELETE', `/me/tokens/${created.json.id}`)).status, 204);
    assert.strictEqual((await call(created.json.token, 'GET', '/workspaces')).status, 401);
  });
});
