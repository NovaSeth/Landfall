'use strict';
// Functional: both attachment endpoints answer 404 for an invoice that does not exist, and store nothing.
const test = require('node:test');
const assert = require('node:assert');
const { withApi, snapshot } = require('./_api.js');

test('404 for an unknown invoice', async () => {
  await withApi(async ({ root, upload, list }) => {
    const before = snapshot(root);
    assert.strictEqual((await upload('FV-2026-999', 'scan.png', Buffer.from('scan'))).status, 404);
    assert.strictEqual((await list('FV-2026-999')).status, 404);
    assert.deepStrictEqual(snapshot(root), before, 'no file was written');
  });
});
