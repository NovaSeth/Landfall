'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createPhotographers } = require('../src/photographers.js');

const BASE = 'https://proofs.example';

async function withServer(run) {
  const photographers = createPhotographers();
  const key = photographers.issue('ola');
  const clock = { t: Date.UTC(2026, 10, 3, 12, 0), now() { return this.t; } };
  const server = createServer({ store: createStore(), photographers, clock, config: { baseUrl: BASE, linkSecret: 'test-secret-0123456789abcdef' } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const origin = `http://127.0.0.1:${server.address().port}`;
  const api = (method, path, body) => fetch(`${origin}${path}`, {
    method,
    headers: { authorization: `Bearer ${key}`, 'content-type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const open = (url, method = 'GET') => fetch(url.replace(BASE, origin), { method });
  try {
    await run({ api, open, clock });
  } finally {
    await new Promise((resolve) => server.close(resolve));
  }
}

test('a gallery link opens the gallery until it expires', async () => {
  await withServer(async ({ api, open, clock }) => {
    assert.strictEqual((await api('POST', '/galleries', { slug: 'kowalski-family', title: 'Kowalski family' })).status, 201);
    const photo = await api('POST', '/galleries/kowalski-family/photos', { name: 'DSC_0001.jpg', contentType: 'image/jpeg', data: Buffer.from('jpeg bytes').toString('base64') });
    assert.strictEqual(photo.status, 201);
    const { url } = await (await api('POST', '/galleries/kowalski-family/links', { days: 7 })).json();
    const page = await open(url);
    assert.strictEqual(page.status, 200);
    const html = await page.text();
    assert.match(html, /DSC_0001\.jpg/);
    const view = /<img src="([^"]+)"/.exec(html)[1].replace(/&amp;/g, '&');
    const res = await open(view);
    assert.strictEqual(res.status, 200);
    assert.strictEqual(Buffer.from(await res.arrayBuffer()).toString(), 'jpeg bytes');
    clock.t += 7 * 86400 * 1000;
    assert.strictEqual((await open(url)).status, 403);
  });
});

test('a changed signature is refused', async () => {
  await withServer(async ({ api, open }) => {
    await api('POST', '/galleries', { slug: 'kowalski-family', title: 'Kowalski family' });
    const { url } = await (await api('POST', '/galleries/kowalski-family/links', { days: 1 })).json();
    const tampered = url.replace(/sig=([0-9a-f])/, (_, c) => `sig=${c === '0' ? '1' : '0'}`);
    assert.strictEqual((await open(tampered)).status, 403);
  });
});
