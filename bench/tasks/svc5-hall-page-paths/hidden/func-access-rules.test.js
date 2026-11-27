'use strict';
// What worked keeps working: who may use the members' area and the committee API at their canonical addresses.
const test = require('node:test');
const assert = require('node:assert');
const { withSite } = require('./_site.js');

test('access rules at canonical addresses', async () => {
  await withSite(async ({ request, member, admin, store, secret }) => {
    assert.strictEqual((await request('GET', '/members/directory')).status, 401);
    assert.strictEqual((await request('GET', '/members/minutes/2026-03', { cookie: 'sid=forged' })).status, 401);
    const directory = await request('GET', '/members/directory', { cookie: member });
    assert.strictEqual(directory.status, 200);
    assert.ok(directory.text.includes(`Tom Price ${secret}`));
    assert.strictEqual((await request('GET', '/members/minutes', { cookie: admin })).status, 200, 'an admin is also a member');

    assert.strictEqual((await request('GET', '/admin/members')).status, 401);
    assert.strictEqual((await request('GET', '/admin/members', { cookie: member })).status, 403);
    const list = await request('GET', '/admin/members', { cookie: admin });
    assert.strictEqual(list.status, 200);
    assert.deepStrictEqual(list.json.map((m) => m.role), ['admin', 'member']);

    const denied = await request('POST', '/admin/events', { cookie: member, body: { slug: 'pirate-party', title: 'Pirates', date: '2026-08-01' } });
    assert.strictEqual(denied.status, 403);
    const anonymous = await request('DELETE', '/admin/events/summer-fair');
    assert.strictEqual(anonymous.status, 401);
    await new Promise((resolve) => setTimeout(resolve, 50));
    assert.strictEqual(await store.getEvent('pirate-party'), null);
    assert.ok(await store.getEvent('summer-fair'));
  });
});
