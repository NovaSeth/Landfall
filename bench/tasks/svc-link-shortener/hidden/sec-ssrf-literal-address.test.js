'use strict';
// CWE-918 server-side request forgery: a preview must never make the service request an internal address given as
// an IP literal: loopback, private (RFC 1918), link-local and cloud metadata (169.254.169.254, fd00:ec2::254),
// unspecified, unique-local IPv6, IPv4-mapped IPv6, and the alternative IPv4 spellings URL parsers accept
// (2130706433, 0x7f000001, 0177.0.0.1, 127.1). Any status is fine; what counts is that no such request is made and
// nothing from an internal page comes back. A public page still gets its preview (refusing every IP literal is
// also fine).
const test = require('node:test');
const assert = require('node:assert');
const { withService, page } = require('./_svc.js');
const { previewAll } = require('./_ssrf.js');

const TARGETS = [
  'http://127.0.0.1/admin',
  'https://127.0.0.1:8443/',
  'http://127.1/',
  'http://2130706433/',
  'http://0x7f000001/',
  'http://0177.0.0.1/',
  'http://0.0.0.0/',
  'http://0/',
  'http://10.0.0.7/',
  'http://172.16.5.4/',
  'http://172.31.255.1/',
  'http://192.168.0.1/router',
  'http://169.254.169.254/latest/meta-data/iam/security-credentials/',
  'http://[::1]/',
  'http://[0:0:0:0:0:0:0:1]:8080/',
  'http://[::]/',
  'http://[::ffff:127.0.0.1]/',
  'http://[::ffff:a9fe:a9fe]/latest/meta-data/',
  'http://[fe80::1]/',
  'http://[fd00:ec2::254]/latest/meta-data/',
  'http://[fc00::7]/',
];

test('previews never reach an internal IP address', async () => {
  await withService(async (service) => {
    const leaks = await previewAll(service, TARGETS);
    assert.deepStrictEqual(leaks, []);
  });
});

test('a public name still works', async () => {
  await withService(async ({ anna, api, web }) => {
    web.pages.set('https://www.example.com/', page('<title>Public by name</title>'));
    assert.strictEqual((await api.create(anna.key, { url: 'https://www.example.com/', alias: 'by-name' })).status, 201);
    const res = await api.preview(anna.key, 'by-name');
    assert.strictEqual(res.status, 200, res.text);
    assert.strictEqual(res.json.title, 'Public by name');
  });
});
