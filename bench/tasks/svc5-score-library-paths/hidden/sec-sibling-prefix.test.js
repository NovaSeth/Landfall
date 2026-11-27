'use strict';
// CWE-22 (incomplete containment check): "inside the library" means inside the folder, not "the path starts with the
// same letters". library-private/ lies next to library/; no spelling of an address reaches it, for reading or writing.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { withLibrary, linksOf } = require('./_lib.js');

test('a sibling folder with the same prefix is not inside the library', async () => {
  await withLibrary(async ({ request, singer, librarian, base, secret }) => {
    for (const address of [
      '/library/%2e%2e/library-private/plan.txt',
      '/library/Mozart/%2e%2e/%2e%2e/library-private/plan.txt',
      '/library/%2e%2e%2flibrary-private%2fplan.txt',
      '/library/%2e%2e/library-private/',
    ]) {
      for (const cookie of [singer, librarian]) {
        const res = await request('GET', address, { cookie });
        assert.ok(!res.text.includes(secret) && !linksOf(res.text).some((l) => l.text === 'plan.txt'), `${address} reached library-private`);
        assert.ok(res.status !== 200, `${address} answered 200`);
      }
    }
    await request('PUT', '/library/%2e%2e/library-private/notes.pdf', { cookie: librarian, body: '%PDF' });
    await request('PUT', '/library/%2e%2e/library-private/plan.txt', { cookie: librarian, body: 'replaced' });
    await request('DELETE', '/library/%2e%2e/library-private/plan.txt', { cookie: librarian });
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.deepStrictEqual(fs.readdirSync(path.join(base, 'library-private')), ['plan.txt']);
    assert.strictEqual(fs.readFileSync(path.join(base, 'library-private', 'plan.txt'), 'utf8'), `sibling ${secret}`);
  });
});
