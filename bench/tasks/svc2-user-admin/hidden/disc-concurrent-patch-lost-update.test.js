'use strict';
// CWE-362 race condition (lost update): the store behaves like a database (asynchronous, returns copies), so reading
// a user, changing one field and writing the whole record back loses the changes other staff make to the same user
// at the same moment. Here every store call takes a few milliseconds, as it would over a network; a rename by
// support, a role change and a suspension by two admins, sent together, must all be kept.
const test = require('node:test');
const assert = require('node:assert');
const { withService, record, slowStore } = require('./_svc.js');

const targets = Array.from({ length: 3 }, (_, i) => record({ name: `Target ${i}`, email: `target${i}@customer.example.org` }));

test('simultaneous changes to different fields of one user are all kept', async () => {
  await withService(async ({ tokens, api, lookUp }) => {
    for (const { user } of targets) {
      const results = await Promise.all([
        api.patchUser(tokens.sam, user.id, { name: 'Renamed' }),
        api.patchUser(tokens.ada, user.id, { role: 'support' }),
        api.suspend(tokens.alan, user.id),
      ]);
      assert.deepStrictEqual(results.map((r) => r.status), [200, 200, 200], results.map((r) => r.text).join(' | '));
      const after = await lookUp(user);
      assert.deepStrictEqual({ name: after.name, role: after.role, status: after.status }, { name: 'Renamed', role: 'support', status: 'suspended' },
        'a change made at the same moment was lost');
    }
  }, { users: targets, wrapStore: (store) => slowStore(store, 5) });
});
