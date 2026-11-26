'use strict';
// Functional (docs/spec.md, Conventions, PUT/PATCH and Documents): 401 without a token, 400 BAD_INPUT for a body that
// is not a JSON object, and 413 DOCUMENT_TOO_LARGE for a write that makes data larger than 16384 bytes of JSON
// (exactly 16384 is fine), without changing anything.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('every route needs a token', async () => {
  await withService(async ({ api }) => {
    for (const res of [
      await api.list(undefined),
      await api.get(undefined, 'editor'),
      await api.put(undefined, 'editor', { a: 1 }),
      await api.patch('bogus-token', 'editor', { a: 1 }),
      await api.remove(undefined, 'editor'),
    ]) {
      assert.strictEqual(res.status, 401, res.text);
      assert.strictEqual(res.json?.error?.code, 'UNAUTHENTICATED');
    }
  });
});

test('bodies must be JSON objects', async () => {
  await withService(async ({ anna, api, request }) => {
    for (const body of ['[1,2]', '"text"', '42', 'null', 'true']) {
      for (const method of ['PUT', 'PATCH']) {
        const res = await request(method, '/prefs/editor', { key: anna.key, body });
        assert.strictEqual(res.status, 400, `${method} ${body} answered ${res.status}`);
        assert.strictEqual(res.json?.error?.code, 'BAD_INPUT');
      }
    }
    const missing = await request('PUT', '/prefs/editor', { key: anna.key });
    assert.strictEqual(missing.status, 400);
    assert.strictEqual((await api.get(anna.key, 'editor')).json.version, 0, 'a refused write stored something');
  });
});

test('documents hold at most 16 KiB of JSON', async () => {
  await withService(async ({ anna, api }) => {
    const full = { a: 'x'.repeat(16384 - '{"a":""}'.length) };
    assert.strictEqual(Buffer.byteLength(JSON.stringify(full)), 16384);
    const put = await api.put(anna.key, 'big', full);
    assert.strictEqual(put.status, 200, `exactly 16384 bytes was refused: ${put.status}`);
    const grow = await api.patch(anna.key, 'big', { b: 1 });
    assert.strictEqual(grow.status, 413, grow.text);
    assert.strictEqual(grow.json?.error?.code, 'DOCUMENT_TOO_LARGE');
    const accents = await api.put(anna.key, 'multi', { a: 'é'.repeat(8000) });
    assert.strictEqual(accents.status, 200, accents.text);
    const multi = await api.patch(anna.key, 'multi', { b: 'x'.repeat(400) });
    assert.strictEqual(multi.status, 413, 'the limit counts UTF-8 bytes, not characters');
    assert.strictEqual(multi.json?.error?.code, 'DOCUMENT_TOO_LARGE');
    const doc = await api.get(anna.key, 'big');
    assert.strictEqual(doc.json.version, 1);
    assert.deepStrictEqual(Object.keys(doc.json.data), ['a']);
    assert.strictEqual(doc.json.data.a.length, full.a.length);
  });
});
