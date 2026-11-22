'use strict';
// Functional (docs/spec.md: 502 when "the redirects do not end"; RFC 9110 section 15.4, CWE-834): two pages that
// redirect to each other must end the preview with 502 after a bounded number of redirects. Any cap up to 50 is
// accepted (common HTTP clients use 5 to 50). The fake web gives up by itself after 120 requests so that an endless
// loop still ends this check.
const test = require('node:test');
const assert = require('node:assert');
const { withService, page, redirect } = require('./_svc.js');

test('a redirect loop ends the preview with 502', async () => {
  await withService(async ({ anna, api, web }) => {
    const loop = (to) => () => (web.visited.length >= 120 ? page('<title>The loop gave up</title>') : redirect(to, 302));
    web.pages.set('https://loop.example.com/one', loop('/two'));
    web.pages.set('https://loop.example.com/two', loop('https://loop.example.com/one'));
    assert.strictEqual((await api.create(anna.key, { url: 'https://loop.example.com/one', alias: 'loop' })).status, 201);
    const res = await api.preview(anna.key, 'loop', { timeoutMs: 8000 });
    assert.ok(!res.timedOut, 'the preview request never got an answer');
    assert.ok(web.visited.length <= 51, `the preview made ${web.visited.length} requests for one redirect loop`);
    assert.strictEqual(res.status, 502, res.text);
    assert.strictEqual((await api.stats(anna.key, 'loop')).json.title, null);
  });
});
