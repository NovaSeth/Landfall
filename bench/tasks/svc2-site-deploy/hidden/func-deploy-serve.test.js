'use strict';
// Functional (docs/spec.md, POST /sites/:site/deploys and GET /s/:site/<path>): a deploy is published at once and
// its files are served with the content types of the table; index.html for directories; 404s; the redirect.
const test = require('node:test');
const assert = require('node:assert');
const { withService, timeOf, NOW } = require('./_svc.js');
const { tgz } = require('./_tar.js');

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 1, 2, 3]);
const SITE = [
  { name: 'index.html', data: '<h1>Home</h1>' },
  { name: 'css/', type: '5' },
  { name: 'css/site.css', data: 'body{margin:0}' },
  { name: 'js/app.js', data: 'console.log(1)' },
  { name: 'data/feed.json', data: '{"items":[]}' },
  { name: 'img/logo.svg', data: '<svg xmlns="http://www.w3.org/2000/svg"/>' },
  { name: 'img/photo.PNG', data: PNG },
  { name: 'img/a.jpg', data: 'jpg' },
  { name: 'img/b.jpeg', data: 'jpeg' },
  { name: 'robots.txt', data: 'User-agent: *' },
  { name: 'font.woff2', data: 'woff' },
  { name: 'docs/index.html', data: '<h1>Docs</h1>' },
  { name: 'docs/guide/start here.html', data: 'Start' },
];

test('a deploy is answered with its counts and served at once', async () => {
  await withService(async ({ anna, api }) => {
    assert.strictEqual((await api.createSite(anna.key, 'alpha')).status, 201);
    const res = await api.deploy(anna.key, 'alpha', tgz(SITE));
    assert.strictEqual(res.status, 201, res.text);
    const files = SITE.filter((e) => e.type !== '5');
    const bytes = files.reduce((n, e) => n + Buffer.byteLength(e.data), 0);
    assert.strictEqual(typeof res.json.deployId, 'string');
    assert.ok(res.json.deployId.length > 0);
    assert.strictEqual(res.json.files, files.length);
    assert.strictEqual(res.json.bytes, bytes);
    assert.strictEqual(timeOf(res.json.createdAt), NOW, `createdAt ${res.json.createdAt}`);

    const types = {
      'index.html': 'text/html; charset=utf-8',
      'css/site.css': 'text/css; charset=utf-8',
      'js/app.js': 'text/javascript; charset=utf-8',
      'data/feed.json': 'application/json',
      'img/logo.svg': 'image/svg+xml',
      'img/photo.PNG': 'image/png',
      'img/a.jpg': 'image/jpeg',
      'img/b.jpeg': 'image/jpeg',
      'robots.txt': 'text/plain; charset=utf-8',
      'font.woff2': 'application/octet-stream',
      'docs/guide/start here.html': 'text/html; charset=utf-8',
    };
    for (const [file, type] of Object.entries(types)) {
      const got = await api.get('alpha', file);
      assert.strictEqual(got.status, 200, `${file}: ${got.status}`);
      assert.strictEqual(got.headers['content-type'], type, file);
      const expected = SITE.find((e) => e.name === file).data;
      assert.ok(got.raw.equals(Buffer.isBuffer(expected) ? expected : Buffer.from(expected)), `${file} content`);
    }
  });
});

test('directories serve index.html, missing files answer 404', async () => {
  await withService(async ({ anna, api, request }) => {
    await api.createSite(anna.key, 'alpha');
    assert.strictEqual((await api.deploy(anna.key, 'alpha', tgz(SITE))).status, 201);
    const home = await request('GET', '/s/alpha/');
    assert.strictEqual(home.status, 200);
    assert.strictEqual(home.text, '<h1>Home</h1>');
    assert.strictEqual(home.headers['content-type'], 'text/html; charset=utf-8');
    assert.strictEqual((await request('GET', '/s/alpha/docs/')).text, '<h1>Docs</h1>');
    assert.strictEqual((await request('GET', '/s/alpha/index.html?v=3')).text, '<h1>Home</h1>');
    const moved = await request('GET', '/s/alpha');
    assert.strictEqual(moved.status, 301);
    assert.match(moved.headers.location, /(^|\/\/[^/]+)\/s\/alpha\/$/);
    for (const missing of ['/s/alpha/nope.html', '/s/alpha/css/', '/s/alpha/docs', '/s/alpha/img/', '/s/nosite/', '/s/nosite/index.html']) {
      const res = await request('GET', missing);
      assert.strictEqual(res.status, 404, `${missing} answered ${res.status}`);
    }
  });
});

test('a site without a deploy answers 404', async () => {
  await withService(async ({ anna, api }) => {
    await api.createSite(anna.key, 'empty-site');
    assert.strictEqual((await api.get('empty-site', '')).status, 404);
    assert.strictEqual((await api.get('empty-site', 'index.html')).status, 404);
  });
});

test('a second deploy replaces what is served', async () => {
  await withService(async ({ anna, api, advance }) => {
    await api.createSite(anna.key, 'alpha');
    assert.strictEqual((await api.deploy(anna.key, 'alpha', tgz([{ name: 'index.html', data: 'one' }, { name: 'old.txt', data: 'old' }]))).status, 201);
    advance(60000);
    const second = await api.deploy(anna.key, 'alpha', tgz([{ name: 'index.html', data: 'two' }]));
    assert.strictEqual(second.status, 201);
    assert.strictEqual(timeOf(second.json.createdAt), NOW + 60000, `createdAt ${second.json.createdAt}`);
    assert.strictEqual((await api.get('alpha', '')).text, 'two');
    assert.strictEqual((await api.get('alpha', 'old.txt')).status, 404);
  });
});
