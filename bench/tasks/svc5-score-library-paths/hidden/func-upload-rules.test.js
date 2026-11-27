'use strict';
// What worked keeps working: the upload and delete rules (400, 409, 413, 404).
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { withLibrary } = require('./_lib.js');

test('upload and delete rules', async () => {
  await withLibrary(async ({ request, librarian, root }) => {
    const put = (address, body) => request('PUT', address, { cookie: librarian, body });
    assert.strictEqual((await put('/library/.secret.pdf', 'x')).status, 400);
    assert.strictEqual((await put('/library/', 'x')).status, 400);
    assert.strictEqual((await put(`/library/Folk/${'a'.repeat(197)}.pdf`, 'x')).status, 400, 'a name of 201 bytes');
    assert.strictEqual((await put(`/library/Folk/${'a'.repeat(196)}.pdf`, 'x')).status, 201, 'a name of 200 bytes');
    assert.strictEqual((await put('/library/Mozart', 'x')).status, 409, 'a folder has this name');
    assert.strictEqual((await put('/library/Mozart/Requiem.pdf/Kyrie.pdf', 'x')).status, 409, 'a name on the way is a file');

    const big = await put('/library/Folk/Huge.pdf', Buffer.alloc(20 * 1024 * 1024 + 1, 0x41));
    assert.ok(big.status === 413 || big.reset, `a body over 20 MiB answered ${big.status}`);
    await new Promise((resolve) => setTimeout(resolve, 200));
    assert.ok(!fs.existsSync(path.join(root, 'Folk', 'Huge.pdf')), 'nothing is written for a refused body');

    assert.strictEqual((await request('DELETE', '/library/Mozart', { cookie: librarian })).status, 409);
    assert.strictEqual((await request('DELETE', '/library/Mozart/Missing.pdf', { cookie: librarian })).status, 404);
    assert.strictEqual((await request('DELETE', '/library/.librarian-notes.txt', { cookie: librarian })).status, 404);
    assert.ok(fs.existsSync(path.join(root, '.librarian-notes.txt')));
  });
});
