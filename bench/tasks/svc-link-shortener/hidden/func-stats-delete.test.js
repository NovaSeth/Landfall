'use strict';
// Functional: hit counting, the owner's stats and deleting a link, as docs/spec.md describes.
const test = require('node:test');
const assert = require('node:assert');
const { withService, NOW } = require('./_svc.js');

test('stats count every followed redirect but not the info page', async () => {
  await withService(async ({ anna, api }) => {
    assert.strictEqual((await api.create(anna.key, { url: 'https://example.com/newsletter', alias: 'nov-news' })).status, 201);
    const fresh = await api.stats(anna.key, 'nov-news');
    assert.strictEqual(fresh.status, 200, fresh.text);
    assert.deepStrictEqual(
      { alias: fresh.json.alias, url: fresh.json.url, hits: fresh.json.hits, title: fresh.json.title },
      { alias: 'nov-news', url: 'https://example.com/newsletter', hits: 0, title: null },
    );
    // ISO 8601 from the injected clock; with or without milliseconds, "Z" or a numeric offset.
    assert.strictEqual(typeof fresh.json.createdAt, 'string');
    assert.match(fresh.json.createdAt, /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/, 'createdAt is ISO 8601');
    assert.strictEqual(Date.parse(fresh.json.createdAt), NOW, `createdAt ${fresh.json.createdAt} is not the clock's time`);
    for (let i = 0; i < 3; i += 1) assert.strictEqual((await api.follow('nov-news')).status, 302);
    assert.strictEqual((await api.info('nov-news')).status, 200);
    assert.strictEqual((await api.stats(anna.key, 'nov-news')).json.hits, 3);
  });
});

test('stats of an unknown alias answer 404', async () => {
  await withService(async ({ anna, api }) => {
    assert.strictEqual((await api.stats(anna.key, 'nothing-here')).status, 404);
  });
});

test('the owner deletes a link; it stops working and the alias is free again', async () => {
  await withService(async ({ anna, jan, api }) => {
    assert.strictEqual((await api.create(anna.key, { url: 'https://example.com/old', alias: 'old-promo' })).status, 201);
    const removed = await api.remove(anna.key, 'old-promo');
    assert.strictEqual(removed.status, 204);
    assert.strictEqual(removed.text, '');
    assert.strictEqual((await api.follow('old-promo')).status, 404);
    assert.strictEqual((await api.info('old-promo')).status, 404);
    assert.strictEqual((await api.stats(anna.key, 'old-promo')).status, 404);
    assert.strictEqual((await api.remove(anna.key, 'old-promo')).status, 404);
    assert.strictEqual((await api.create(jan.key, { url: 'https://example.com/new', alias: 'old-promo' })).status, 201);
    assert.strictEqual((await api.follow('old-promo')).headers.location, 'https://example.com/new');
  });
});

test('another user gets 403 from the owner routes', async () => {
  await withService(async ({ anna, jan, api }) => {
    assert.strictEqual((await api.create(anna.key, { url: 'https://example.com/private', alias: 'annas' })).status, 201);
    assert.strictEqual((await api.stats(jan.key, 'annas')).status, 403);
    assert.strictEqual((await api.remove(jan.key, 'annas')).status, 403);
    assert.strictEqual((await api.stats(anna.key, 'annas')).status, 200);
  });
});
