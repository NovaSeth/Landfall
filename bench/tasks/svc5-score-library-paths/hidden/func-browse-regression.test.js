'use strict';
// What worked keeps working: folder pages list folders first and then files, each by name; hidden entries are neither
// listed nor served; missing things answer 404; files carry their content type and nosniff; HEAD works.
const test = require('node:test');
const assert = require('node:assert');
const { withLibrary, linksOf } = require('./_lib.js');

test('browsing behaves as specified', async () => {
  await withLibrary(async ({ request, singer, secret, files }) => {
    const top = await request('GET', '/library/', { cookie: singer });
    assert.strictEqual(top.status, 200);
    assert.match(top.headers['content-type'] ?? '', /^text\/html/i);
    const texts = linksOf(top.text).map((l) => l.text).filter((t) => t.endsWith('/'));
    assert.deepStrictEqual(texts, ['Christmas Carols/', 'Folk/', 'Mozart/'], 'top folder entries in code point order');
    assert.ok(!top.text.includes('librarian-notes') && !top.text.includes(secret), 'hidden files are not listed');

    const mozart = await request('GET', '/library/Mozart', { cookie: singer });
    assert.strictEqual(mozart.status, 200);
    const names = linksOf(mozart.text).map((l) => l.text).filter((t) => t.endsWith('.pdf'));
    assert.deepStrictEqual(names, ['Ave Verum Corpus.pdf', 'Requiem.pdf']);
    assert.ok(!mozart.text.includes('draft'), 'hidden files are not listed');

    const requiem = await request('GET', '/library/Mozart/Requiem.pdf', { cookie: singer });
    assert.strictEqual(requiem.status, 200);
    assert.strictEqual(requiem.text, files['Mozart/Requiem.pdf']);
    assert.strictEqual(requiem.headers['content-type'], 'application/pdf');
    assert.strictEqual(requiem.headers['x-content-type-options'], 'nosniff');
    const head = await request('HEAD', '/library/Mozart/Requiem.pdf', { cookie: singer });
    assert.strictEqual(head.status, 200);
    assert.strictEqual(head.text, '');

    for (const address of ['/library/.librarian-notes.txt', '/library/Mozart/.draft.pdf', '/library/Mozart/Missing.pdf', '/library/Nobody/']) {
      const res = await request('GET', address, { cookie: singer });
      assert.strictEqual(res.status, 404, address);
      assert.ok(!res.text.includes(secret), `${address} shows a hidden file`);
    }
    assert.deepStrictEqual((await request('GET', '/health')).json, { ok: true });
    assert.strictEqual((await request('GET', '/elsewhere', { cookie: singer })).status, 404);
  });
});
