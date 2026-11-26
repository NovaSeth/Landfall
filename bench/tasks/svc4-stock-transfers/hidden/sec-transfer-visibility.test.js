'use strict';
// CWE-639 Authorization Bypass Through User-Controlled Key (IDOR), ASVS 5.0 V8.2.2, OWASP API1:2023: a transfer
// belongs to its two warehouses. A user with no role in either never sees it: 404 by id (like a transfer that does not
// exist), absent from lists, and no action on it. Users with a role at either end see it.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is4xx } = require('./_svc.js');

test("a transfer is invisible outside its two warehouses", async () => {
  await withService(async ({ api, seed, transfer }) => {
    await seed('wh_berlin', 'MUG', 10);
    const sent = await api.dispatch('sam', transfer({ quantity: 2, note: 'for the Munich pop-up' }));
    assert.strictEqual(sent.status, 201, sent.text);
    const id = sent.json.id;

    const byId = await api.get('nora', id);
    assert.strictEqual(byId.status, 404, `nora (hamburg only) read the transfer: ${byId.status}`);
    assert.ok(!byId.text.includes('pop-up'), 'the transfer leaked');
    const list = await api.list('nora');
    assert.strictEqual(list.status, 200);
    assert.deepStrictEqual(list.json.data, []);
    assert.ok(is4xx(await api.receive('nora', id)));
    assert.ok(is4xx(await api.cancel('nora', id)));

    for (const name of ['sam', 'otto', 'paul', 'vera']) {
      const res = await api.get(name, id);
      assert.strictEqual(res.status, 200, `${name} has a role at one end and should see it`);
      assert.deepStrictEqual((await api.list(name)).json.data.map((t) => t.id), [id], `${name}'s list`);
    }
  });
});
