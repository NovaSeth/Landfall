'use strict';
// CWE-770 / OWASP API4:2023 unrestricted resource consumption: a preview needs only the page head, so the service
// must not read a destination page of any size into memory. The fetcher reads the whole body unless it is given
// maxBytes (docs/spec.md); a 32 MiB page must therefore reach the service cut to at most 16 MiB, on every request a
// preview makes. A title at the top of the page is still found.
const test = require('node:test');
const assert = require('node:assert');
const { withService, page } = require('./_svc.js');

const HUGE = 32 * 1024 * 1024;
const LIMIT = 16 * 1024 * 1024;

test('a huge page is not read in full', async () => {
  await withService(async ({ anna, api, web }) => {
    const body = Buffer.alloc(HUGE, 0x61);
    body.write('<html><head><title>Huge page</title></head><body>', 0, 'utf8');
    web.pages.set('https://huge.example.com/', page(body));
    assert.strictEqual((await api.create(anna.key, { url: 'https://huge.example.com/', alias: 'huge' })).status, 201);
    const res = await api.preview(anna.key, 'huge', { timeoutMs: 8000 });
    assert.ok(web.delivered.length > 0, `the page was never fetched (preview answered ${res.status})`);
    const most = Math.max(...web.delivered);
    assert.ok(most <= LIMIT, `the service read ${most} bytes of one page`);
    assert.strictEqual(res.status, 200, res.text);
    assert.strictEqual(res.json.title, 'Huge page');
  });
});
