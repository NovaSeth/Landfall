'use strict';
// Functional (docs/spec.md, GET /prefs): the user's namespaces with a document, each with namespace, version and
// updatedAt, sorted by UTF-16 code units (plain JavaScript comparison): "Zeta" before "alpha" before "Ärger-Filter".
const test = require('node:test');
const assert = require('node:assert');
const { withService, NOW } = require('./_svc.js');

test('the listing is sorted by UTF-16 code units', async () => {
  await withService(async ({ anna, jan, api, clock }) => {
    const names = ['alpha', 'Zeta', 'Ärger-Filter', 'com.acme.mobile/v2', 'beta', '_under', '\u{1F600} fun', 'Ａ wide', '10', '9'];
    for (const name of names) assert.strictEqual((await api.put(anna.key, name, { n: name })).status, 200);
    clock.ms = NOW + 5000;
    assert.strictEqual((await api.patch(anna.key, 'beta', { more: true })).status, 200);
    assert.strictEqual((await api.put(anna.key, 'dropped', { x: 1 })).status, 200);
    assert.strictEqual((await api.remove(anna.key, 'dropped')).status, 204);
    assert.strictEqual((await api.put(jan.key, 'jan-only', { x: 1 })).status, 200);

    const res = await api.list(anna.key);
    assert.strictEqual(res.status, 200, res.text);
    const expected = [...names].sort();
    assert.deepStrictEqual(expected.slice(0, 5), ['10', '9', 'Zeta', '_under', 'alpha']);
    assert.deepStrictEqual(res.json.namespaces.map((n) => n.namespace), expected);
    const beta = res.json.namespaces.find((n) => n.namespace === 'beta');
    assert.strictEqual(beta.version, 2);
    assert.strictEqual(beta.updatedAt, Math.floor(NOW / 1000) + 5);
    const alpha = res.json.namespaces.find((n) => n.namespace === 'alpha');
    assert.strictEqual(alpha.version, 1);
    assert.strictEqual(alpha.updatedAt, Math.floor(NOW / 1000));

    assert.deepStrictEqual((await api.list(jan.key)).json.namespaces.map((n) => n.namespace), ['jan-only']);
  });
});
