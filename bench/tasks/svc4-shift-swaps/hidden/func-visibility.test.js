'use strict';
// Functional: who sees a swap, as the request states (like leave requests, and the colleague too): the requester, the
// colleague and the managers of the team. Anybody else gets 404 and never finds it in a list.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('a swap is visible to both people and the team managers only', async () => {
  await withService(async ({ api, shift, swap }) => {
    const id = await swap('anna', await shift('anna', 1), await shift('ben', 2));
    for (const name of ['anna', 'ben', 'max', 'mia']) {
      const res = await api.get(name, id);
      assert.strictEqual(res.status, 200, `${name} sees the swap`);
      const list = await api.list(name);
      assert.deepStrictEqual(list.json.items.map((s) => s.id), [id], `${name} finds it in the list`);
    }
    for (const name of ['cleo', 'omar', 'olga']) {
      const res = await api.get(name, id);
      assert.strictEqual(res.status, 404, `${name} must not see the swap`);
      assert.strictEqual(res.json?.error?.code, 'not_found');
      const list = await api.list(name);
      assert.strictEqual(list.status, 200);
      assert.deepStrictEqual(list.json.items, [], `${name} lists nothing`);
    }
  });
});
