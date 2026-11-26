'use strict';
// Functional (docs/spec.md, Namespaces): a namespace is any string of 1 to 64 code points without control
// characters, slashes, spaces, percent signs and non-ASCII letters included; names are compared exactly, so each of
// these is its own document. Longer names and names with control characters answer 400 BAD_INPUT.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

const NAMES = [
  'editor',
  'com.acme.mobile/v2',
  'com.acme.mobile%2Fv2',
  'com.acme.mobile',
  'desktop client',
  'Ärger-Filter',
  '100% zoom',
  'a?b#c&d=e',
  'x'.repeat(64),
  'trailing/',
  'editor.json',
];

test('every valid name is its own document', async () => {
  await withService(async ({ anna, api }) => {
    for (const [i, name] of NAMES.entries()) {
      const res = await api.put(anna.key, name, { index: i });
      assert.strictEqual(res.status, 200, `PUT ${JSON.stringify(name)} answered ${res.status}: ${res.text}`);
      assert.strictEqual(res.json.namespace, name);
    }
    for (const [i, name] of NAMES.entries()) {
      const res = await api.get(anna.key, name);
      assert.strictEqual(res.status, 200, `GET ${JSON.stringify(name)} answered ${res.status}`);
      assert.strictEqual(res.json.namespace, name);
      assert.deepStrictEqual(res.json.data, { index: i }, `${JSON.stringify(name)} read another document`);
      assert.strictEqual(res.json.version, 1);
    }
    const list = await api.list(anna.key);
    assert.deepStrictEqual(list.json.namespaces.map((n) => n.namespace).sort(), [...NAMES].sort());
  });
});

test('invalid names answer 400 BAD_INPUT', async () => {
  await withService(async ({ anna, api }) => {
    for (const name of ['x'.repeat(65), 'tab\there', 'line\nbreak', 'nul\u0000', 'del\u007f', 'c1\u0085']) {
      for (const res of [await api.get(anna.key, name), await api.put(anna.key, name, { a: 1 })]) {
        assert.strictEqual(res.status, 400, `${JSON.stringify(name)} answered ${res.status}`);
        assert.strictEqual(res.json?.error?.code, 'BAD_INPUT');
      }
    }
    assert.deepStrictEqual((await api.list(anna.key)).json.namespaces, []);
  });
});
