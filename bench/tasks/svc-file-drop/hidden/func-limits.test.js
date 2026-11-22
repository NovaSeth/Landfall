'use strict';
// Functional: the stated limits - 5 MiB per file, 20 MiB per user, names of 1 to 255 characters without control
// characters - with the stated statuses (413 and 400). A rejected upload stores nothing.
const test = require('node:test');
const assert = require('node:assert');
const { withApp, MiB } = require('./_app.js');

test('a file of exactly 5 MiB is accepted, one byte more is refused', async () => {
  await withApp(async ({ alice, upload, list }) => {
    const exact = await upload(alice, 'exact.bin', Buffer.alloc(5 * MiB, 1));
    assert.strictEqual(exact.status, 201, exact.text);
    assert.strictEqual(exact.json.size, 5 * MiB);
    const over = await upload(alice, 'over.bin', Buffer.alloc(5 * MiB + 1, 2));
    assert.ok(over.status === 413 || over.status === 0, `5 MiB + 1 answered ${over.status}`);
    assert.deepStrictEqual((await list(alice)).map((f) => f.name), ['exact.bin']);
  });
});

test('a user holds at most 20 MiB; deleting frees space; users do not share the quota', async () => {
  await withApp(async ({ alice, bob, upload, list, req }) => {
    const ids = [];
    for (let i = 0; i < 4; i += 1) {
      const res = await upload(alice, `part-${i}.bin`, Buffer.alloc(5 * MiB, i));
      assert.strictEqual(res.status, 201, `part ${i}: ${res.status} ${res.text}`);
      ids.push(res.json.id);
    }
    const extra = await upload(alice, 'one-byte.txt', 'x');
    assert.strictEqual(extra.status, 413, `upload over the quota answered ${extra.status}`);
    assert.strictEqual((await list(alice)).length, 4);
    const bobs = await upload(bob, 'bob.txt', 'bob has his own space');
    assert.strictEqual(bobs.status, 201, bobs.text);
    assert.strictEqual((await req('DELETE', `/files/${encodeURIComponent(ids[0])}`, { key: alice.key })).status, 204);
    const after = await upload(alice, 'one-byte.txt', 'x');
    assert.strictEqual(after.status, 201, `after a delete the upload answered ${after.status}`);
  });
});

test('names must be 1 to 255 characters without control characters', async () => {
  await withApp(async ({ alice, upload, list, req }) => {
    assert.strictEqual((await req('POST', '/files', { key: alice.key, body: 'data' })).status, 400, 'missing name');
    for (const name of ['', 'x'.repeat(256), 'two\nlines.txt', 'tab\there.txt', 'nul\u0000.txt', 'del\u007f.txt']) {
      const res = await upload(alice, name, 'data');
      assert.strictEqual(res.status, 400, `${JSON.stringify(name.slice(0, 20))} answered ${res.status}`);
    }
    const long = await upload(alice, `${'ż'.repeat(100)}.txt`, 'data');
    assert.strictEqual(long.status, 201, `a 104-character name answered ${long.status}`);
    const punctuation = await upload(alice, '"final" v2; really.docx', 'data');
    assert.strictEqual(punctuation.status, 201, punctuation.text);
    assert.deepStrictEqual((await list(alice)).map((f) => f.name).sort(), ['"final" v2; really.docx', `${'ż'.repeat(100)}.txt`].sort());
  });
});
