'use strict';
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { createFileStore } = require('../src/files.js');

test('the file store reads, writes, renames and lists', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'files-test-'));
  try {
    const files = createFileStore(root);
    assert.strictEqual(await files.read('meters/40000001.json'), null);
    await files.write('meters/40000001.json.tmp', '{"a":1}');
    await files.rename('meters/40000001.json.tmp', 'meters/40000001.json');
    assert.strictEqual(await files.read('meters/40000001.json'), '{"a":1}');
    assert.deepStrictEqual(await files.list('meters'), ['40000001.json']);
    assert.deepStrictEqual(await files.list('nothing'), []);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});
