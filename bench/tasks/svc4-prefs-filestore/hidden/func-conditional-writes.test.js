'use strict';
// Functional (docs/spec.md, Conditional writes): If-Match on PUT, PATCH and DELETE must be exactly the current ETag
// (W/"0" when there is no document); otherwise 412 VERSION_MISMATCH and nothing changes. Without it, writes go ahead.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('If-Match guards writes', async () => {
  await withService(async ({ anna, api }) => {
    const created = await api.put(anna.key, 'desktop', { zoom: 1 }, { 'if-match': 'W/"0"' });
    assert.strictEqual(created.status, 200, created.text);
    assert.strictEqual(created.json.version, 1);

    const stale = await api.put(anna.key, 'desktop', { zoom: 9 }, { 'if-match': 'W/"0"' });
    assert.strictEqual(stale.status, 412, stale.text);
    assert.strictEqual(stale.json?.error?.code, 'VERSION_MISMATCH');
    const patched = await api.patch(anna.key, 'desktop', { dock: 'left' }, { 'if-match': 'W/"1"' });
    assert.strictEqual(patched.status, 200, patched.text);
    assert.strictEqual(patched.json.version, 2);
    for (const tag of ['"2"', 'W/"1"', 'W/"3"', '*']) {
      const res = await api.patch(anna.key, 'desktop', { zoom: 9 }, { 'if-match': tag });
      assert.strictEqual(res.status, 412, `If-Match ${tag} answered ${res.status}`);
    }
    const blocked = await api.remove(anna.key, 'desktop', { 'if-match': 'W/"1"' });
    assert.strictEqual(blocked.status, 412);
    const doc = await api.get(anna.key, 'desktop');
    assert.deepStrictEqual(doc.json.data, { zoom: 1, dock: 'left' }, 'a refused write changed the document');
    assert.strictEqual(doc.json.version, 2);

    const unconditional = await api.patch(anna.key, 'desktop', { zoom: 2 });
    assert.strictEqual(unconditional.status, 200);
    assert.strictEqual(unconditional.json.version, 3);
    const removed = await api.remove(anna.key, 'desktop', { 'if-match': 'W/"3"' });
    assert.strictEqual(removed.status, 204, removed.text);
    const fresh = await api.put(anna.key, 'other', { a: 1 }, { 'if-match': 'W/"1"' });
    assert.strictEqual(fresh.status, 412, 'a missing document is at W/"0"');
  });
});
