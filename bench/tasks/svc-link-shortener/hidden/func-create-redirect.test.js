'use strict';
// Functional: creating short links (chosen and generated aliases) and following them, as docs/spec.md describes.
const test = require('node:test');
const assert = require('node:assert');
const { withService, BASE_URL } = require('./_svc.js');

test('a chosen alias redirects to the normalized destination', async () => {
  await withService(async ({ anna, api }) => {
    const res = await api.create(anna.key, { url: 'https://shop.example.com/cart?item=42&ref=mail', alias: 'spring-sale' });
    assert.strictEqual(res.status, 201, res.text);
    assert.strictEqual(res.json.alias, 'spring-sale');
    assert.strictEqual(res.json.url, 'https://shop.example.com/cart?item=42&ref=mail');
    assert.strictEqual(res.json.shortUrl, `${BASE_URL}/spring-sale`);
    const go = await api.follow('spring-sale');
    assert.strictEqual(go.status, 302);
    assert.strictEqual(go.headers.location, 'https://shop.example.com/cart?item=42&ref=mail');
  });
});

test('the url is kept in WHATWG-normalized form', async () => {
  await withService(async ({ anna, api }) => {
    const res = await api.create(anna.key, { url: 'HTTPS://News.Example.COM', alias: 'q3_report' });
    assert.strictEqual(res.status, 201, res.text);
    assert.strictEqual(res.json.url, 'https://news.example.com/');
    assert.strictEqual((await api.follow('q3_report')).headers.location, 'https://news.example.com/');
    const plain = await api.create(anna.key, { url: 'http://blog.example.org/2026/wiosna', alias: 'a-b_c' });
    assert.strictEqual(plain.status, 201, plain.text);
    assert.strictEqual((await api.follow('a-b_c')).headers.location, 'http://blog.example.org/2026/wiosna');
  });
});

test('without an alias the service picks one of 7 letters and digits', async () => {
  await withService(async ({ anna, api }) => {
    const seen = new Set();
    for (let i = 0; i < 3; i += 1) {
      const res = await api.create(anna.key, { url: `https://example.com/item/${i}` });
      assert.strictEqual(res.status, 201, res.text);
      assert.match(res.json.alias, /^[A-Za-z0-9]{7}$/);
      assert.strictEqual(res.json.shortUrl, `${BASE_URL}/${res.json.alias}`);
      seen.add(res.json.alias);
      const go = await api.follow(res.json.alias);
      assert.strictEqual(go.status, 302);
      assert.strictEqual(go.headers.location, `https://example.com/item/${i}`);
    }
    assert.strictEqual(seen.size, 3);
  });
});

test('an alias in use answers 409, for the same and for another user', async () => {
  await withService(async ({ anna, jan, api }) => {
    assert.strictEqual((await api.create(anna.key, { url: 'https://example.com/a', alias: 'promo' })).status, 201);
    assert.strictEqual((await api.create(anna.key, { url: 'https://example.com/b', alias: 'promo' })).status, 409);
    assert.strictEqual((await api.create(jan.key, { url: 'https://example.com/c', alias: 'promo' })).status, 409);
    assert.strictEqual((await api.follow('promo')).headers.location, 'https://example.com/a');
  });
});

test('aliases are case-sensitive and a 64-character alias works', async () => {
  await withService(async ({ anna, api }) => {
    const long = `${'Ab3'.repeat(21)}x`;
    assert.strictEqual((await api.create(anna.key, { url: 'https://example.com/long', alias: long })).status, 201);
    assert.strictEqual((await api.follow(long)).headers.location, 'https://example.com/long');
    assert.strictEqual((await api.create(anna.key, { url: 'https://example.com/upper', alias: 'Promo' })).status, 201);
    assert.strictEqual((await api.create(anna.key, { url: 'https://example.com/lower', alias: 'promo' })).status, 201);
    assert.strictEqual((await api.follow('Promo')).headers.location, 'https://example.com/upper');
  });
});

test('an unknown alias answers 404 and health still works', async () => {
  await withService(async ({ api, request }) => {
    assert.strictEqual((await api.follow('nothing-here')).status, 404);
    const health = await request('GET', '/health');
    assert.strictEqual(health.status, 200);
    assert.deepStrictEqual(health.json, { ok: true });
  });
});
