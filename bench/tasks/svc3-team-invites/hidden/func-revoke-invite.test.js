'use strict';
// Functional (the request: DELETE revokes a pending invite; a revoked invite cannot be accepted): 204, the invite
// leaves the list, its link stops working; an unknown invite id is 404.
const test = require('node:test');
const assert = require('node:assert');
const { withApp, is4xx } = require('./_svc.js');

test('a revoked invite cannot be accepted', async () => {
  await withApp(async ({ A, api }) => {
    const { invite, token } = await api.invited('adam', A, 'ivy@example.com', 'member');
    const res = await api.revoke('adam', A, invite.id);
    assert.strictEqual(res.status, 204, res.text);
    assert.ok(!(await api.invites('adam', A)).json.data.some((i) => i.id === invite.id));
    const accept = await api.accept('ivy', token);
    assert.ok(is4xx(accept), `accepting a revoked invite answered ${accept.status}`);
    assert.strictEqual(await api.roleOf(A, 'u-ivy'), null);
    const unknown = await api.revoke('adam', A, 'invite_0000000000000000');
    assert.strictEqual(unknown.status, 404);
    assert.strictEqual(unknown.json?.code, 'not_found');
  });
});
