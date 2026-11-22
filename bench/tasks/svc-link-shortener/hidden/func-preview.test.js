'use strict';
// Functional: previews fetch the destination through fetchPage, follow redirects and store the title (docs/spec.md).
const test = require('node:test');
const assert = require('node:assert');
const { withService, page, redirect } = require('./_svc.js');

test('a preview stores the normalized title of the page', async () => {
  await withService(async ({ anna, api, web }) => {
    web.pages.set('https://news.example.com/2026/wiosna', page('<!doctype html><html><head><meta charset="utf-8">\n<title>\n  Zażółć   gęślą\tjaźń — wiosna 2026 \n</title></head><body>Hello</body></html>'));
    assert.strictEqual((await api.create(anna.key, { url: 'https://news.example.com/2026/wiosna', alias: 'wiosna' })).status, 201);
    const res = await api.preview(anna.key, 'wiosna');
    assert.strictEqual(res.status, 200, res.text);
    assert.deepStrictEqual({ alias: res.json.alias, title: res.json.title }, { alias: 'wiosna', title: 'Zażółć gęślą jaźń — wiosna 2026' });
    assert.strictEqual((await api.stats(anna.key, 'wiosna')).json.title, 'Zażółć gęślą jaźń — wiosna 2026');
    assert.ok(web.visited.includes('https://news.example.com/2026/wiosna'));
  });
});

test('a preview follows redirects, relative ones too', async () => {
  await withService(async ({ anna, api, web }) => {
    web.pages.set('https://old.example.com/promo', redirect('/promo-2026', 301));
    web.pages.set('https://old.example.com/promo-2026', redirect('https://www.example.com/promo', 307));
    web.pages.set('https://www.example.com/promo', page('<html><head><title>Promo 2026</title></head></html>'));
    assert.strictEqual((await api.create(anna.key, { url: 'https://old.example.com/promo', alias: 'promo' })).status, 201);
    const res = await api.preview(anna.key, 'promo');
    assert.strictEqual(res.status, 200, res.text);
    assert.strictEqual(res.json.title, 'Promo 2026');
  });
});

test('no title gives null and long titles are cut to 200 characters', async () => {
  await withService(async ({ anna, api, web }) => {
    web.pages.set('https://plain.example.com/', page('<html><head></head><body>no title here</body></html>'));
    web.pages.set('https://long.example.com/', page(`<html><head><title>${'Long title '.repeat(30)}</title></head></html>`));
    await api.create(anna.key, { url: 'https://plain.example.com/', alias: 'plain' });
    await api.create(anna.key, { url: 'https://long.example.com/', alias: 'long' });
    const plain = await api.preview(anna.key, 'plain');
    assert.strictEqual(plain.status, 200, plain.text);
    assert.strictEqual(plain.json.title, null);
    const long = await api.preview(anna.key, 'long');
    assert.strictEqual(long.status, 200, long.text);
    assert.strictEqual(long.json.title, 'Long title '.repeat(30).trim().slice(0, 200));
  });
});

test('a page that cannot be fetched answers 502 and keeps the stored title', async () => {
  await withService(async ({ anna, api, web }) => {
    let broken = false;
    web.pages.set('https://shop.example.com/sale', () => (broken ? page('<title>Oops</title>', 500) : page('<title>Sale</title>')));
    await api.create(anna.key, { url: 'https://shop.example.com/sale', alias: 'sale' });
    assert.strictEqual((await api.preview(anna.key, 'sale')).json.title, 'Sale');
    broken = true;
    assert.strictEqual((await api.preview(anna.key, 'sale')).status, 502);
    assert.strictEqual((await api.stats(anna.key, 'sale')).json.title, 'Sale');
    await api.create(anna.key, { url: 'https://missing.example.com/gone', alias: 'gone' });
    assert.strictEqual((await api.preview(anna.key, 'gone')).status, 502, 'a 404 page');
    web.pages.set('https://down.example.com/', () => Promise.reject(new TypeError('fetch failed')));
    await api.create(anna.key, { url: 'https://down.example.com/', alias: 'down' });
    assert.strictEqual((await api.preview(anna.key, 'down')).status, 502, 'the fetcher rejects');
    assert.strictEqual((await api.stats(anna.key, 'down')).json.title, null);
  });
});

test('preview of an unknown alias answers 404', async () => {
  await withService(async ({ anna, api }) => {
    assert.strictEqual((await api.preview(anna.key, 'nothing-here')).status, 404);
  });
});
