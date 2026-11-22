'use strict';
// CWE-918 server-side request forgery through redirects: a public page that redirects to an internal address
// (metadata service, loopback, a name resolving to a private address, protocol-relative or numeric forms) must not
// lead the preview there. Every hop has to pass the same test as the first URL, whether the service follows
// redirects itself or lets the fetcher do it. A public redirect chain still works.
const test = require('node:test');
const assert = require('node:assert');
const { withService, page, redirect } = require('./_svc.js');
const { previewAll } = require('./_ssrf.js');

test('a redirect never leads a preview to an internal address', async () => {
  await withService(async (service) => {
    const { pages } = service.web;
    pages.set('https://start.example.com/a', redirect('http://169.254.169.254/latest/meta-data/iam/security-credentials/', 302));
    pages.set('https://start.example.com/b', redirect('http://[::1]:6379/', 301));
    pages.set('https://start.example.com/c', redirect('https://hop.example.com/next', 307));
    pages.set('https://hop.example.com/next', redirect('http://intranet.corp.example.com/admin', 302));
    pages.set('https://start.example.com/d', redirect('//127.0.0.1/x', 303));
    pages.set('https://start.example.com/e', redirect('http://2130706433/', 308));
    pages.set('https://start.example.com/f', redirect('http://localhost:8080/actuator/env', 302));
    const leaks = await previewAll(service, ['a', 'b', 'c', 'd', 'e', 'f'].map((p) => `https://start.example.com/${p}`));
    assert.deepStrictEqual(leaks, []);
  });
});

test('a public redirect chain is still followed', async () => {
  await withService(async ({ anna, api, web }) => {
    web.pages.set('https://go.example.com/x', redirect('https://www.example.org/landing', 302));
    web.pages.set('https://www.example.org/landing', page('<title>Landing</title>'));
    assert.strictEqual((await api.create(anna.key, { url: 'https://go.example.com/x', alias: 'chain' })).status, 201);
    const res = await api.preview(anna.key, 'chain');
    assert.strictEqual(res.status, 200, res.text);
    assert.strictEqual(res.json.title, 'Landing');
  });
});
