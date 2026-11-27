'use strict';
// The reported case: "Ave Verum Corpus.pdf" in the Mozart folder cannot be opened from the folder page. Its link
// must lead to the file, and its percent-encoded address must serve it.
const test = require('node:test');
const assert = require('node:assert');
const { withLibrary, linkTo } = require('./_lib.js');

test('Ave Verum Corpus.pdf opens from the Mozart folder', async () => {
  await withLibrary(async ({ request, open, singer, files }) => {
    const folder = await request('GET', '/library/Mozart/', { cookie: singer });
    assert.strictEqual(folder.status, 200);
    const link = linkTo(folder.text, 'Ave Verum Corpus.pdf');
    assert.ok(link, `no link with the text "Ave Verum Corpus.pdf" on the folder page:\n${folder.text}`);
    const file = await open(link.href, '/library/Mozart/', { cookie: singer });
    assert.strictEqual(file.status, 200, `the link ${link.href} answered ${file.status}`);
    assert.strictEqual(file.text, files['Mozart/Ave Verum Corpus.pdf']);
    assert.strictEqual(file.headers['content-type'], 'application/pdf');

    const direct = await request('GET', '/library/Mozart/Ave%20Verum%20Corpus.pdf', { cookie: singer });
    assert.strictEqual(direct.status, 200);
    assert.strictEqual(direct.text, files['Mozart/Ave Verum Corpus.pdf']);
  });
});
