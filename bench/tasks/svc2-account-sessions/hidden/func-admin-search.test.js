'use strict';
// Functional (docs/spec.md, GET /admin/users): admins only (401 without a session, 403 for an account not in
// config.adminEmails, which may be written in any letter case); answers the accounts whose email or name contains q
// without regard to letter case, sorted by email, each as { id, email, name, disabled }; no q or an empty one gives all.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('admin search', async () => {
  await withService(async ({ api }) => {
    const admin = await api.signUp('support@example.com', 'Support Desk');
    const zoe = await api.signUp('zoe@example.com', 'Zoe Adams');
    await api.signUp('adam@example.org', 'Adam Smith');
    await api.signUp('Bob@Shop.example', 'Bob Adamson');
    await api.signUp('carol@example.com', 'Carol White');

    assert.strictEqual((await api.search(undefined, 'adam')).status, 401, 'without a session');
    assert.strictEqual((await api.search(zoe.cookie, 'adam')).status, 403, 'as a user who is not an admin');

    const emails = async (q) => {
      const res = await api.search(admin.cookie, q);
      assert.strictEqual(res.status, 200, `q=${q} answered ${res.status} ${res.text}`);
      assert.ok(Array.isArray(res.json.users), 'no users array');
      return res.json.users.map((u) => u.email);
    };
    assert.deepStrictEqual(await emails('adam'), ['adam@example.org', 'bob@shop.example', 'zoe@example.com']);
    assert.deepStrictEqual(await emails('ADAM'), ['adam@example.org', 'bob@shop.example', 'zoe@example.com']);
    assert.deepStrictEqual(await emails('white'), ['carol@example.com']);
    assert.deepStrictEqual(await emails('@example'), ['adam@example.org', 'carol@example.com', 'support@example.com', 'zoe@example.com']);
    assert.deepStrictEqual(await emails('nobody'), []);
    const all = ['adam@example.org', 'bob@shop.example', 'carol@example.com', 'support@example.com', 'zoe@example.com'];
    assert.deepStrictEqual(await emails(undefined), all);
    assert.deepStrictEqual(await emails(''), all);

    const one = (await api.search(admin.cookie, 'zoe')).json.users;
    assert.strictEqual(one.length, 1);
    assert.deepStrictEqual({ id: one[0].id, email: one[0].email, name: one[0].name, disabled: one[0].disabled },
      { id: zoe.id, email: 'zoe@example.com', name: 'Zoe Adams', disabled: false });
  }, { adminEmails: ['Support@Example.COM'] });
});
