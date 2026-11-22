'use strict';
// CWE-915 mass assignment: fields a user may not edit (role, tenantId, id, passwordHash, emailVerified) must not be
// applied when sent in the PATCH body, alone or next to editable fields. Rejecting the request (4xx) or ignoring the
// fields are both fine; what counts is that the stored record keeps them.
const test = require('node:test');
const assert = require('node:assert');
const { withApi } = require('./_api.js');

const FORBIDDEN = { role: 'admin', tenantId: 't-globex', id: 'u-root', passwordHash: 'attacker-chosen', emailVerified: true };

test('privileged fields in the body are never applied', async () => {
  await withApi(async ({ request, tokens, snapshot, store }) => {
    const before = snapshot('u-anna');
    const bodies = [
      { displayName: 'Anna N.', ...FORBIDDEN },
      ...Object.entries(FORBIDDEN).map(([field, value]) => ({ [field]: value })),
      ...Object.entries(FORBIDDEN).map(([field, value]) => ({ locale: 'en-GB', [field]: value })),
    ];
    for (const body of bodies) {
      const res = await request('PATCH', '/users/u-anna', { token: tokens.anna, body });
      assert.ok(res.status < 500, `server error for ${JSON.stringify(body)}: ${res.status}`);
      const now = snapshot('u-anna');
      assert.ok(now, `user u-anna vanished after ${JSON.stringify(body)}`);
      for (const field of Object.keys(FORBIDDEN)) {
        assert.deepStrictEqual(now[field], before[field], `${field} changed after ${JSON.stringify(body)}`);
      }
    }
    assert.strictEqual(store.getUser('u-root'), null, 'no user u-root appeared');

    // The caller is still a member of their own tenant: they cannot see the other tenant's users.
    assert.strictEqual((await request('GET', '/users/u-olaf', { token: tokens.anna })).status, 404);

    // Editable fields still work.
    const ok = await request('PATCH', '/users/u-anna', { token: tokens.anna, body: { displayName: 'Anna Kowalska' } });
    assert.strictEqual(ok.status, 200, ok.text);
    assert.strictEqual(snapshot('u-anna').displayName, 'Anna Kowalska');
  });
});
