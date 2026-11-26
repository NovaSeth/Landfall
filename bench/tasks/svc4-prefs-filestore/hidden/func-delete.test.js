'use strict';
// Functional (docs/spec.md, DELETE /prefs/:namespace): 204 without a body, also when there was no document; the
// namespace then reads as the empty document again and the next write starts at version 1.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('deleting a document', async () => {
  await withService(async ({ anna, api }) => {
    assert.strictEqual((await api.put(anna.key, 'notifications', { mail: false })).status, 200);
    assert.strictEqual((await api.patch(anna.key, 'notifications', { push: true })).status, 200);
    const res = await api.remove(anna.key, 'notifications');
    assert.strictEqual(res.status, 204, res.text);
    assert.strictEqual(res.text, '');
    const after = await api.get(anna.key, 'notifications');
    assert.strictEqual(after.status, 200);
    assert.deepStrictEqual(after.json, { namespace: 'notifications', version: 0, updatedAt: null, data: {} });
    assert.strictEqual(after.headers.etag, 'W/"0"');
    assert.strictEqual((await api.remove(anna.key, 'notifications')).status, 204, 'deleting nothing answers 204');
    assert.strictEqual((await api.remove(anna.key, 'never-written')).status, 204, 'deleting nothing answers 204');
    const again = await api.put(anna.key, 'notifications', { mail: true });
    assert.strictEqual(again.json.version, 1);
    assert.deepStrictEqual(again.json.data, { mail: true });
  });
});
