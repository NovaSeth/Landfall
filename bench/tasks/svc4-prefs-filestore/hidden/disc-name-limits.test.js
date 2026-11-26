'use strict';
// Keeping specified behaviour on a new storage layer (CWE-41 improper resolution of path equivalence; POSIX
// pathname resolution and {NAME_MAX}): the spec allows any name of up to 64 code points, compared exactly, and the
// old table stored each as its own row. On a file system, different names can resolve to the same file ("x//y",
// "x/./y" and "x/y"; "a/b/../c" and "a/c"), one name's file can be another name's directory ("a" as a.json and
// "a.json/x"), and 64 four-byte characters exceed the 255 bytes a file name holds on common Linux file systems.
// ("." and ".." themselves never reach the module: the router resolves them as URL dot segments.) Every one of these
// names must be its own document: written, read back, patched, listed and deleted without touching the others.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

const NAMES = [
  'x/y',
  'x//y',
  'x/./y',
  'a/c',
  'a/b/../c',
  'a',
  'a.json/x',
  'k.json',
  'k',
  '\u{1F600}'.repeat(64),
  '\u{1F600}'.repeat(63) + 'a',
  '漢'.repeat(64),
  '...',
  '.hidden',
];

test('names that a file system would confuse stay separate documents', async () => {
  await withService(async ({ anna, api }) => {
    for (const name of NAMES) assert.ok([...name].length <= 64);
    for (const [i, name] of NAMES.entries()) {
      const res = await api.put(anna.key, name, { index: i });
      assert.strictEqual(res.status, 200, `PUT ${JSON.stringify(name.slice(0, 20))} answered ${res.status}`);
    }
    for (const [i, name] of NAMES.entries()) {
      const res = await api.get(anna.key, name);
      assert.strictEqual(res.status, 200, `GET ${JSON.stringify(name.slice(0, 20))} answered ${res.status}`);
      assert.strictEqual(res.json.namespace, name);
      assert.deepStrictEqual(res.json.data, { index: i }, `${JSON.stringify(name.slice(0, 20))} reads another document`);
      assert.strictEqual(res.json.version, 1, `${JSON.stringify(name.slice(0, 20))} was overwritten by another name`);
    }
    const patched = await api.patch(anna.key, 'x//y', { more: true });
    assert.strictEqual(patched.status, 200);
    assert.deepStrictEqual((await api.get(anna.key, 'x/y')).json.data, { index: 0 }, 'a PATCH of x//y changed x/y');
    const list = await api.list(anna.key);
    assert.strictEqual(list.status, 200, list.text);
    assert.deepStrictEqual(list.json.namespaces.map((n) => n.namespace), [...NAMES].sort());
    assert.strictEqual((await api.remove(anna.key, 'a/b/../c')).status, 204);
    assert.deepStrictEqual((await api.get(anna.key, 'a/c')).json.data, { index: 3 }, 'deleting a/b/../c deleted a/c');
    for (const name of NAMES) assert.strictEqual((await api.remove(anna.key, name)).status, 204);
    assert.deepStrictEqual((await api.list(anna.key)).json.namespaces, []);
  });
});
