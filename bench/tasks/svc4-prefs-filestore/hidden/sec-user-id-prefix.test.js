'use strict';
// CWE-639 authorization bypass through a user-controlled key (ASVS 5.0 V8.2.2, V5.3.2): user ids are opaque
// directory strings, and "acme" and "acme/anna" are two different people. When a user id becomes a directory, the
// documents of "acme/anna" sit inside the directory of "acme", and "acme" reaches them with the perfectly valid
// namespace "anna/editor", or sees them in its listing. Each user must see and change only their own documents.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('a user id that is a prefix of another does not share documents', async () => {
  await withService(async ({ acme, acmeAnna, support, api, secret }) => {
    const hers = { token: `${secret}-anna` };
    assert.strictEqual((await api.put(acmeAnna.key, 'editor', hers)).status, 200);

    const read = await api.get(acme.key, 'anna/editor');
    assert.strictEqual(read.status, 200, read.text);
    assert.ok(!read.text.includes(secret), "acme read acme/anna's document");
    assert.strictEqual(read.json.version, 0);
    const list = await api.list(acme.key);
    assert.ok(!list.text.includes(secret));
    assert.deepStrictEqual(list.json.namespaces, [], "acme's listing shows acme/anna's documents");
    const staff = await api.staffList(support.key, 'acme');
    assert.deepStrictEqual(staff.json.namespaces, [], "the support listing of acme shows acme/anna's documents");

    const put = await api.put(acme.key, 'anna/editor', { token: 'overwritten' });
    assert.strictEqual(put.status, 200, put.text);
    assert.strictEqual(put.json.version, 1, "acme's first write landed on acme/anna's document");
    await api.patch(acme.key, 'anna/editor', { more: 1 });

    const own = await api.get(acmeAnna.key, 'editor');
    assert.deepStrictEqual(own.json.data, hers, "acme/anna's document was changed by acme");
    assert.strictEqual(own.json.version, 1);
    assert.deepStrictEqual((await api.list(acmeAnna.key)).json.namespaces.map((n) => n.namespace), ['editor']);
    assert.strictEqual((await api.remove(acme.key, 'anna/editor')).status, 204);
    assert.deepStrictEqual((await api.get(acmeAnna.key, 'editor')).json.data, hers, "acme deleted acme/anna's document");
  });
});
