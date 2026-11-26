'use strict';
// Functional (docs/spec.md, Routes for support staff): admins read any user's documents and listing; everyone else
// gets 403 FORBIDDEN, for their own user id too; without a token 401.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('support staff can read, others cannot', async () => {
  await withService(async ({ anna, jan, support, api }) => {
    const made = await api.put(anna.key, 'com.acme.mobile/v2', { theme: 'dark' });
    assert.strictEqual(made.status, 200);
    assert.strictEqual((await api.put(anna.key, 'editor', { tabs: 2 })).status, 200);

    const one = await api.staffGet(support.key, 'user-anna', 'com.acme.mobile/v2');
    assert.strictEqual(one.status, 200, one.text);
    assert.deepStrictEqual(one.json, made.json);
    assert.strictEqual(one.headers.etag, 'W/"1"');
    const list = await api.staffList(support.key, 'user-anna');
    assert.strictEqual(list.status, 200, list.text);
    assert.deepStrictEqual(list.json.namespaces.map((n) => n.namespace), ['com.acme.mobile/v2', 'editor']);
    const nobody = await api.staffList(support.key, 'user-nobody');
    assert.deepStrictEqual(nobody.json, { namespaces: [] });
    const empty = await api.staffGet(support.key, 'user-jan', 'editor');
    assert.deepStrictEqual(empty.json, { namespace: 'editor', version: 0, updatedAt: null, data: {} });

    for (const res of [
      await api.staffGet(jan.key, 'user-anna', 'editor'),
      await api.staffList(jan.key, 'user-anna'),
      await api.staffGet(anna.key, 'user-anna', 'editor'),
      await api.staffList(anna.key, 'user-anna'),
    ]) {
      assert.strictEqual(res.status, 403, res.text);
      assert.strictEqual(res.json?.error?.code, 'FORBIDDEN');
      assert.doesNotMatch(res.text, /tabs|dark/);
    }
    assert.strictEqual((await api.staffList(undefined, 'user-anna')).status, 401);
  });
});
