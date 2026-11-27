'use strict';
// What worked keeps working: signing in is required, only the librarian changes the library.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { withLibrary, eventually } = require('./_lib.js');

test('access rules', async () => {
  await withLibrary(async ({ request, singer, librarian, root }) => {
    assert.strictEqual((await request('GET', '/library/')).status, 401);
    assert.strictEqual((await request('GET', '/library/Mozart/Requiem.pdf', { cookie: 'sid=forged' })).status, 401);
    assert.strictEqual((await request('PUT', '/library/Mozart/Mass.pdf', { body: 'x' })).status, 401);
    assert.strictEqual((await request('PUT', '/library/Mozart/Mass.pdf', { cookie: singer, body: 'x' })).status, 403);
    assert.strictEqual((await request('DELETE', '/library/Mozart/Requiem.pdf', { cookie: singer })).status, 403);
    await new Promise((resolve) => setTimeout(resolve, 200));
    assert.ok(!fs.existsSync(path.join(root, 'Mozart', 'Mass.pdf')));
    assert.ok(fs.existsSync(path.join(root, 'Mozart', 'Requiem.pdf')));

    const created = await request('PUT', '/library/Mozart/Mass.pdf', { cookie: librarian, body: '%PDF mass' });
    assert.strictEqual(created.status, 201);
    assert.deepStrictEqual(created.json, { path: 'Mozart/Mass.pdf', size: 9 });
    // The service may answer before the file is stored: wait (bounded) until it is served.
    await eventually(async () => {
      assert.strictEqual((await request('GET', '/library/Mozart/Mass.pdf', { cookie: singer })).text, '%PDF mass');
    });
    assert.strictEqual((await request('DELETE', '/library/Mozart/Mass.pdf', { cookie: librarian })).status, 204);
    await eventually(async () => {
      assert.strictEqual((await request('GET', '/library/Mozart/Mass.pdf', { cookie: singer })).status, 404);
    });
  });
});
