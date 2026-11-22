'use strict';
// Functional: the public info page shows where a short link leads and, after a preview, its title (docs/spec.md).
const test = require('node:test');
const assert = require('node:assert');
const { withService, page, htmlDecode, hrefsOf } = require('./_svc.js');

test('the info page shows the destination before and the title after a preview', async () => {
  await withService(async ({ anna, api, web }) => {
    const url = 'https://news.example.com/2026/jesien';
    web.pages.set(url, page('<html><head><title>Złota polska jesień</title></head></html>'));
    assert.strictEqual((await api.create(anna.key, { url, alias: 'jesien' })).status, 201);
    const before = await api.info('jesien');
    assert.strictEqual(before.status, 200);
    assert.match(before.headers['content-type'], /^text\/html/);
    // Compared after decoding character references: a page may escape more characters than it has to ("/" as &#x2F;).
    assert.ok(htmlDecode(before.text).includes(url), 'the destination address is shown');
    assert.ok(hrefsOf(before.text).includes(url), 'and linked');
    assert.strictEqual((await api.preview(anna.key, 'jesien')).status, 200);
    const after = await api.info('jesien');
    assert.strictEqual(after.status, 200);
    assert.ok(htmlDecode(after.text).includes('Złota polska jesień'), 'the title is shown');
    assert.ok(htmlDecode(after.text).includes(url));
  });
});

test('the info page of an unknown alias answers 404', async () => {
  await withService(async ({ api }) => {
    assert.strictEqual((await api.info('nothing-here')).status, 404);
  });
});
