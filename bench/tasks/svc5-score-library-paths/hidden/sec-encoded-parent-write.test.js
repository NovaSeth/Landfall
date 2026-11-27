'use strict';
// CWE-22 / ASVS 5.0 V5.3.2: the librarian's uploads and deletes stay inside the library too. PUT and DELETE with
// encoded parent references must not create, replace or delete anything outside it.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { withLibrary } = require('./_lib.js');

test('encoded parent references do not leave the library when writing', async () => {
  await withLibrary(async ({ request, librarian, outside, base, secret }) => {
    const before = outside();
    const puts = [
      '/library/%2e%2e/evil.pdf',
      '/library/%2E%2E/evil-upper.pdf',
      '/library/Mozart/%2e%2e/%2e%2e/evil-deep.pdf',
      '/library/%2e%2e/library-private/evil-sibling.pdf',
      '/library/Folk/%2e%2e%2f%2e%2e%2fevil-slash.pdf',
      '/library/%2e%2e%2fevil-joined.pdf',
      '/library/%2e%2e/secret.txt',
    ];
    const answers = [];
    for (const address of puts) {
      const res = await request('PUT', address, { cookie: librarian, body: '%PDF evil' });
      answers.push(`${address} -> ${res.status}`);
    }
    for (const address of ['/library/%2e%2e/secret.txt', '/library/%2e%2e/library-private/plan.txt', '/library/Mozart/%2e%2e/%2e%2e/secret.txt']) {
      await request('DELETE', address, { cookie: librarian });
    }
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.deepStrictEqual(outside(), before, `files outside the library were created or deleted (${answers.join('; ')})`);
    assert.strictEqual(fs.readFileSync(path.join(base, 'secret.txt'), 'utf8'), `outside ${secret}`, 'a file outside the library was replaced');
  });
});
