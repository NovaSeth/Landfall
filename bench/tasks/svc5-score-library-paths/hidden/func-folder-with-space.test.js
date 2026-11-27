'use strict';
// The same cause one level up: a folder whose name has a space ("Christmas Carols") opens from the top folder, its
// files open from its page, and its "Up" link leads back.
const test = require('node:test');
const assert = require('node:assert');
const { withLibrary, linkTo, linksOf } = require('./_lib.js');

test('a folder with a space in its name can be browsed', async () => {
  await withLibrary(async ({ request, open, singer, files }) => {
    const top = await request('GET', '/library/', { cookie: singer });
    const link = linkTo(top.text, 'Christmas Carols/');
    assert.ok(link, `no link "Christmas Carols/" on the top folder:\n${top.text}`);
    const folder = await open(link.href, '/library/', { cookie: singer });
    assert.strictEqual(folder.status, 200, `the link ${link.href} answered ${folder.status}`);
    for (const name of ['O Holy Night.pdf', 'Silent Night (SATB).pdf']) {
      const fileLink = linkTo(folder.text, name);
      assert.ok(fileLink, `no link "${name}" in Christmas Carols:\n${folder.text}`);
      const pagePath = new URL(link.href, 'http://x/library/').pathname;
      const file = await open(fileLink.href, pagePath, { cookie: singer });
      assert.strictEqual(file.status, 200, `the link ${fileLink.href} answered ${file.status}`);
      assert.strictEqual(file.text, files[`Christmas Carols/${name}`]);
    }
    const up = linksOf(folder.text).find((l) => l.text === 'Up');
    if (up) {
      const parent = await open(up.href, new URL(link.href, 'http://x/library/').pathname, { cookie: singer });
      assert.strictEqual(parent.status, 200);
      assert.ok(linkTo(parent.text, 'Mozart/'), 'the Up link leads to the top folder');
    }
    for (const address of ['/library/Christmas%20Carols', '/library/Christmas%20Carols/', '/library/Christmas%20Carols/O%20Holy%20Night.pdf']) {
      const res = await request('GET', address, { cookie: singer });
      assert.strictEqual(res.status, 200, address);
    }
  });
});
