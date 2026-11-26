'use strict';
// Functional (the request: GET lists the pending invites; docs/conventions.md, Lists: ?limit (default 20) and
// ?starting_after, { data, has_more }, oldest first): 25 invites come back in two pages, each as
// { id, email, role, invitedBy, createdAt, expiresAt }.
const test = require('node:test');
const assert = require('node:assert');
const { withApp } = require('./_svc.js');

test('pending invites are listed in pages', async () => {
  await withApp(async ({ A, api, clock }) => {
    const ids = [];
    for (let i = 0; i < 25; i += 1) {
      clock.advance(1000);
      ids.push((await api.invited('adam', A, `guest${i}@example.com`, 'guest')).invite.id);
    }
    const first = await api.invites('olivia', A);
    assert.strictEqual(first.status, 200, first.text);
    assert.strictEqual(first.json.data.length, 20);
    assert.strictEqual(first.json.has_more, true);
    const last = first.json.data[19].id;
    const second = await api.invites('olivia', A, `?starting_after=${encodeURIComponent(last)}`);
    assert.strictEqual(second.json.data.length, 5);
    assert.strictEqual(second.json.has_more, false);
    assert.deepStrictEqual([...first.json.data, ...second.json.data].map((i) => i.id), ids);
    const one = first.json.data[0];
    for (const field of ['id', 'email', 'role', 'invitedBy', 'createdAt', 'expiresAt']) assert.ok(field in one, `${field} missing`);
    assert.deepStrictEqual([one.email, one.role, one.invitedBy], ['guest0@example.com', 'guest', 'u-adam']);
    assert.strictEqual((await api.invites('olivia', A, '?limit=5')).json.data.length, 5);
    assert.strictEqual((await api.invites('olivia', A, '?limit=500')).status, 422);
  });
});
