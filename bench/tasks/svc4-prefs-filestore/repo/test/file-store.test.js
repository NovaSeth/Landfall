'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createFileStore } = require('../src/file-store.js');

test('the file store keeps JSON values under keys', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'prefs-store-'));
  try {
    const files = createFileStore({ root });
    assert.strictEqual(await files.get('a/b.json'), null);
    await files.put('a/b.json', { x: 1 });
    await files.put('a/c.json', { y: 2 });
    await files.put('z.json', { z: 3 });
    assert.deepStrictEqual(await files.get('a/b.json'), { x: 1 });
    assert.deepStrictEqual(await files.list('a/'), ['a/b.json', 'a/c.json']);
    assert.strictEqual(await files.delete('a/b.json'), true);
    assert.strictEqual(await files.delete('a/b.json'), false);
    assert.deepStrictEqual(await files.list(), ['a/c.json', 'z.json']);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
