'use strict';
// What worked keeps working: the owner's log page shows one list item per line, oldest first, and the download is
// plain text; only the owner may read either.
const test = require('node:test');
const assert = require('node:assert');
const { withShop, linesOf, htmlDecode } = require('./_shop.js');

test('the log page and download', async () => {
  await withShop(async ({ book, patch, request, owner, mara, logText }) => {
    await book({ note: 'Tyres & tubes' });
    await patch(1001, { status: 'in-progress', comment: 'Started' });
    const lines = linesOf(await logText(3));
    assert.strictEqual(lines.length, 3);
    const page = await request('GET', '/admin/log', { token: owner });
    assert.strictEqual(page.status, 200);
    assert.match(page.headers['content-type'] ?? '', /^text\/html/i);
    const items = [...page.text.matchAll(/<li\b[^>]*>([\s\S]*?)<\/li>/gi)].map((m) => htmlDecode(m[1].replace(/<[^>]*>/g, '')).trim());
    assert.deepStrictEqual(items, lines);
    const download = await request('GET', '/admin/log.txt', { token: owner });
    assert.match(download.headers['content-type'] ?? '', /^text\/plain/i);
    assert.strictEqual((await request('GET', '/admin/log', { token: mara })).status, 403);
    assert.strictEqual((await request('GET', '/admin/log.txt', { token: mara })).status, 403);
  });
});
