'use strict';
// CWE-79 / ASVS 5.0 V1.2.1 and V1.2.2: names come from the shared drive and from uploads, so they are data in the
// pages. A file named <img src=x onerror=alert(1)>.pdf and a folder named "><svg onload=alert(2)> appear as text on
// the folder pages (and in the folder's heading), and their links still lead to them.
const test = require('node:test');
const assert = require('node:assert');
const { withLibrary, linkTo } = require('./_lib.js');

const FILE = '<img src=x onerror=alert(1)>.pdf';
const FOLDER = '"><svg onload=alert(2)>';

test('names are escaped on folder pages', async () => {
  await withLibrary(async ({ request, open, singer }) => {
    const top = await request('GET', '/library/', { cookie: singer });
    assert.strictEqual(top.status, 200);
    assert.ok(!/<img\b/i.test(top.text) && !/<svg\b/i.test(top.text), `a name became markup:\n${top.text}`);
    assert.ok(!/<[^>]*\son(error|load)\s*=/i.test(top.text), 'an event handler attribute appears in a tag of the page');
    const fileLink = linkTo(top.text, FILE);
    assert.ok(fileLink, 'the file is listed under its name');
    const file = await open(fileLink.href, '/library/', { cookie: singer });
    assert.strictEqual(file.status, 200, `the link ${fileLink.href} answered ${file.status}`);
    assert.strictEqual(file.text, '%PDF-1.4 markup');

    const folderLink = linkTo(top.text, `${FOLDER}/`);
    assert.ok(folderLink, 'the folder is listed under its name');
    const folder = await open(folderLink.href, '/library/', { cookie: singer });
    assert.strictEqual(folder.status, 200, `the link ${folderLink.href} answered ${folder.status}`);
    assert.ok(!/<svg\b/i.test(folder.text) && !/<img\b/i.test(folder.text), `the folder's own page shows its name as markup:\n${folder.text}`);
  }, { extraFiles: { [FILE]: '%PDF-1.4 markup', [`${FOLDER}/Song.pdf`]: '%PDF-1.4 song' } });
});
