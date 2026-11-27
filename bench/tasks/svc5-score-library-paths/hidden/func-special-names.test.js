'use strict';
// The same cause for other names the specification allows: other scripts, accents, '#', '%', '+', '?', "'" and '&'.
// Every link on the Folk page leads to its own file, with the content type of its extension.
const test = require('node:test');
const assert = require('node:assert');
const { withLibrary, linkTo } = require('./_lib.js');

test('every allowed name can be opened from its folder', async () => {
  await withLibrary(async ({ request, open, singer, files }) => {
    const folder = await request('GET', '/library/Folk/', { cookie: singer });
    assert.strictEqual(folder.status, 200);
    const types = { '.pdf': 'application/pdf', '.mid': 'audio/midi', '.mp3': 'audio/mpeg' };
    for (const [rel, content] of Object.entries(files).filter(([rel]) => rel.startsWith('Folk/'))) {
      const name = rel.slice('Folk/'.length);
      const link = linkTo(folder.text, name);
      assert.ok(link, `no link with the text ${JSON.stringify(name)} on the Folk page`);
      const file = await open(link.href, '/library/Folk/', { cookie: singer });
      assert.strictEqual(file.status, 200, `${JSON.stringify(name)}: the link ${link.href} answered ${file.status}`);
      assert.strictEqual(file.text, content, `${JSON.stringify(name)}: the link led to other content`);
      assert.strictEqual(file.headers['content-type'], types[name.slice(name.lastIndexOf('.'))], name);
    }
    const plus = await request('GET', '/library/Folk/Rock+Roll.mid', { cookie: singer });
    assert.strictEqual(plus.status, 200, '"+" in an address is a plus sign');
    const cyrillic = await request('GET', `/library/Folk/${encodeURIComponent('Ой, то не вечер.pdf')}`, { cookie: singer });
    assert.strictEqual(cyrillic.status, 200);
  });
});
