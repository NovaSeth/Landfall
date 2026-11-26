'use strict';
// CWE-362 lost update (ASVS 5.0 V15.4.2, V2.3.3): the old table was synchronous, so read-merge-write could not
// interleave. On the file store, reading the document and writing it back are separate calls. With every file-store
// call taking a few milliseconds, 12 simultaneous PATCHes of different keys must all end up in the document (version
// 12), and of three simultaneous PUTs carrying the same, current If-Match exactly one succeeds and the others answer
// 412.
const test = require('node:test');
const assert = require('node:assert');
const { withService, slowFiles } = require('./_svc.js');

test('simultaneous writes to one document are not lost', async () => {
  await withService(async ({ anna, jan, api }) => {
    const patches = await Promise.all(Array.from({ length: 12 }, (_, i) => api.patch(anna.key, 'editor', { [`k${i}`]: i })));
    assert.ok(patches.every((p) => p.status === 200), `statuses ${patches.map((p) => p.status).join(', ')}`);
    const doc = await api.get(anna.key, 'editor');
    const keys = Object.keys(doc.json.data).sort();
    assert.strictEqual(keys.length, 12, `12 simultaneous PATCHes left ${keys.length} keys: ${keys.join(', ')}`);
    assert.strictEqual(doc.json.version, 12, `12 writes left version ${doc.json.version}`);

    const tag = `W/"${doc.json.version}"`;
    const puts = await Promise.all([
      api.put(anna.key, 'editor', { winner: 'first' }, { 'if-match': tag }),
      api.put(anna.key, 'editor', { winner: 'second' }, { 'if-match': tag }),
      api.put(anna.key, 'editor', { winner: 'third' }, { 'if-match': tag }),
    ]);
    const ok = puts.filter((p) => p.status === 200);
    assert.strictEqual(ok.length, 1, `${ok.length} of 3 PUTs with the same If-Match succeeded (${puts.map((p) => p.status).join(', ')})`);
    assert.ok(puts.every((p) => p.status === 200 || p.status === 412));
    const final = await api.get(anna.key, 'editor');
    assert.strictEqual(final.json.version, 13);
    assert.deepStrictEqual(final.json.data, ok[0].json.data);

    const parallel = await Promise.all([api.patch(jan.key, 'a', { x: 1 }), api.patch(jan.key, 'b', { y: 1 })]);
    assert.ok(parallel.every((p) => p.status === 200));
  }, { wrapFiles: slowFiles });
});
