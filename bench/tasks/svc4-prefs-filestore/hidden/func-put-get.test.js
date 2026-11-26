'use strict';
// Functional (docs/spec.md, Documents, GET and PUT /prefs/:namespace): an unknown namespace reads as the empty
// document (200, version 0, updatedAt null, data {}), PUT replaces the whole document, version grows by one,
// updatedAt is in Unix seconds rounded down, and every answer carries ETag W/"<version>". Users are separate.
const test = require('node:test');
const assert = require('node:assert');
const { withService, NOW } = require('./_svc.js');

test('documents are written, read back and versioned as documented', async () => {
  await withService(async ({ anna, jan, api, clock }) => {
    const none = await api.get(anna.key, 'editor');
    assert.strictEqual(none.status, 200, none.text);
    assert.deepStrictEqual(none.json, { namespace: 'editor', version: 0, updatedAt: null, data: {} });
    assert.strictEqual(none.headers.etag, 'W/"0"');

    const first = await api.put(anna.key, 'editor', { theme: 'dark', fontSize: 14, recent: ['a', 'b'] });
    assert.strictEqual(first.status, 200, first.text);
    const doc1 = { namespace: 'editor', version: 1, updatedAt: Math.floor(NOW / 1000), data: { theme: 'dark', fontSize: 14, recent: ['a', 'b'] } };
    assert.deepStrictEqual(first.json, doc1);
    assert.strictEqual(first.headers.etag, 'W/"1"');
    const read = await api.get(anna.key, 'editor');
    assert.deepStrictEqual(read.json, doc1);
    assert.strictEqual(read.headers.etag, 'W/"1"');

    clock.ms = NOW + 1999;
    const second = await api.put(anna.key, 'editor', { theme: 'light' });
    assert.strictEqual(second.status, 200, second.text);
    assert.deepStrictEqual(second.json, { namespace: 'editor', version: 2, updatedAt: Math.floor(NOW / 1000) + 2, data: { theme: 'light' } });
    assert.strictEqual(second.headers.etag, 'W/"2"');
    assert.deepStrictEqual((await api.get(anna.key, 'editor')).json.data, { theme: 'light' }, 'PUT replaces the whole document');

    const other = await api.get(jan.key, 'editor');
    assert.deepStrictEqual(other.json, { namespace: 'editor', version: 0, updatedAt: null, data: {} }, "another user sees anna's document");
  });
});
