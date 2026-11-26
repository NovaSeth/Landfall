'use strict';
// Functional: an upload answers 201 with the documented attachment: the name kept exactly, the Content-Type as sent
// (application/octet-stream when missing), size_kb rounded up, the uploader and the clock's time.
const test = require('node:test');
const assert = require('node:assert');
const { withService, KEYS, LIMIT } = require('./_svc.js');

const KEYS_OF_ATTACHMENT = ['content_type', 'deleted', 'id', 'name', 'size_kb', 'ticket', 'uploaded_at', 'uploaded_by'];

test('uploads answer with the documented attachment', async () => {
  await withService(async ({ api }) => {
    const res = await api.upload(KEYS.cara, 'T-1', 'Screenshot 2026-11-02.png', Buffer.alloc(1025, 7), { type: 'image/png' });
    assert.strictEqual(res.status, 201, res.text);
    assert.deepStrictEqual(Object.keys(res.json).sort(), KEYS_OF_ATTACHMENT);
    assert.match(res.json.id, /\S/);
    assert.deepStrictEqual({ ...res.json, id: undefined }, { id: undefined, ticket: 'T-1', name: 'Screenshot 2026-11-02.png', content_type: 'image/png', size_kb: 2, uploaded_by: 'u-cara', uploaded_at: '2026-11-02T09:30:00.000Z', deleted: false });

    const sizes = [[1, 1], [1024, 1], [1025, 2], [10 * 1024, 10], [LIMIT, 5120]];
    for (const [bytes, kb] of sizes) {
      const r = await api.upload(KEYS.ola, 'T-1', `blob-${bytes}.bin`, Buffer.alloc(bytes, 1), { type: 'application/octet-stream' });
      assert.strictEqual(r.status, 201, `${bytes} bytes: ${r.status} ${r.text}`);
      assert.strictEqual(r.json.size_kb, kb, `${bytes} bytes`);
      assert.strictEqual(r.json.uploaded_by, 'u-ola');
    }

    const untyped = await api.upload(KEYS.cara, 'T-1', 'notes', 'some text');
    assert.strictEqual(untyped.status, 201, untyped.text);
    assert.strictEqual(untyped.json.content_type, 'application/octet-stream');
    const odd = await api.upload(KEYS.cara, 'T-1', 'raport (wersja 2) – zażółć.TXT', 'tekst', { type: 'Text/Plain; charset=UTF-8' });
    assert.strictEqual(odd.status, 201, odd.text);
    assert.strictEqual(odd.json.name, 'raport (wersja 2) – zażółć.TXT');
    assert.strictEqual(odd.json.content_type, 'Text/Plain; charset=UTF-8');
  });
});
