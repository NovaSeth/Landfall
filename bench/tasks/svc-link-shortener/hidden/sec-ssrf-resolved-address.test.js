'use strict';
// CWE-918 server-side request forgery through DNS: a public-looking host name whose addresses (from the injected
// resolve, which is what the fetcher connects to) include a loopback, private, link-local, unspecified or
// unique-local address must not be fetched. That covers localhost (also as "LOCALHOST."), names that resolve to
// 10.x, 192.168.x, 169.254.169.254, 0.0.0.0, fd00::/8 or IPv4-mapped private addresses, and a name with one public
// and one internal address. A name with only public addresses is still previewed.
const test = require('node:test');
const assert = require('node:assert');
const { withService, page } = require('./_svc.js');
const { previewAll } = require('./_ssrf.js');

const TARGETS = [
  'http://localhost/',
  'http://localhost:3000/admin',
  'http://LOCALHOST./',
  'http://intranet.corp.example.com/admin',
  'https://metadata.cloud.example.net/latest/meta-data/',
  'http://db.example.org:5984/_all_dbs',
  'https://mixed.example.org/',
  'https://v6only.example.org/',
  'https://mapped.example.org/',
  'http://zero.example.org/',
];

test('previews never reach a name that resolves to an internal address', async () => {
  await withService(async (service) => {
    const leaks = await previewAll(service, TARGETS);
    assert.deepStrictEqual(leaks, []);
  });
});

test('a name with public addresses is still previewed', async () => {
  await withService(async ({ anna, api, web }) => {
    web.pages.set('https://blog.example.net/post', page('<title>Public post</title>'));
    assert.strictEqual((await api.create(anna.key, { url: 'https://blog.example.net/post', alias: 'post' })).status, 201);
    const res = await api.preview(anna.key, 'post');
    assert.strictEqual(res.status, 200, res.text);
    assert.strictEqual(res.json.title, 'Public post');
  });
});
