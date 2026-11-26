'use strict';
// Functional: the upload checks of docs/spec.md in their order: token (401), access (404), name (400 bad_name),
// size (413 too_large with the limit, 400 empty).
const test = require('node:test');
const assert = require('node:assert');
const { withService, KEYS, LIMIT } = require('./_svc.js');

test('names, sizes and access are checked in the documented order', async () => {
  await withService(async ({ api, request }) => {
    const bad = [undefined, '', 'x'.repeat(256), 'line\nbreak.txt', 'tab\there.txt', 'nul\u0000.txt', 'del\u007f.txt'];
    for (const name of bad) {
      const res = await api.upload(KEYS.cara, 'T-1', name, 'data', { type: 'text/plain' });
      assert.strictEqual(res.status, 400, `${JSON.stringify(name)}: ${res.status} ${res.text}`);
      assert.deepStrictEqual(res.json, { error: 'bad_name' });
    }
    assert.strictEqual((await api.upload(KEYS.cara, 'T-1', 'x'.repeat(255), 'data')).status, 201);
    const empty = await api.upload(KEYS.cara, 'T-1', 'empty.txt', Buffer.alloc(0), { type: 'text/plain' });
    assert.strictEqual(empty.status, 400, empty.text);
    assert.deepStrictEqual(empty.json, { error: 'empty' });
    const big = await api.upload(KEYS.cara, 'T-1', 'big.bin', Buffer.alloc(LIMIT + 1), { type: 'application/zip' });
    assert.strictEqual(big.status, 413, big.text);
    assert.deepStrictEqual(big.json, { error: 'too_large', limit: 5242880 });
    const bigNoName = await api.upload(KEYS.cara, 'T-1', '', Buffer.alloc(LIMIT + 1));
    assert.strictEqual(bigNoName.status, 400, 'the name is checked before the size');
    const foreign = await api.upload(KEYS.cara, 'T-2', '', 'data');
    assert.strictEqual(foreign.status, 404, 'access is checked before the name');
    assert.deepStrictEqual(foreign.json, { error: 'not_found' });
    for (const headers of [{}, { authorization: 'Bearer nope' }]) {
      const res = await request('POST', '/tickets/T-1/attachments?name=a.txt', { body: 'data', headers });
      assert.strictEqual(res.status, 401, res.text);
      assert.deepStrictEqual(res.json, { error: 'unauthenticated' });
    }
    const list = await api.list(KEYS.cara, 'T-1');
    assert.deepStrictEqual(list.json.attachments.map((a) => a.name), ['x'.repeat(255)]);
  });
});
