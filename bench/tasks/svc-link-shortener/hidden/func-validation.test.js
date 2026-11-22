'use strict';
// Functional: authentication and the input rules for POST /links stated in docs/spec.md.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('signed-in routes answer 401 without a valid key', async () => {
  await withService(async ({ anna, api, request }) => {
    assert.strictEqual((await api.create(undefined, { url: 'https://example.com/' })).status, 401);
    assert.strictEqual((await api.create('sl_not-a-real-key', { url: 'https://example.com/' })).status, 401);
    assert.strictEqual((await request('POST', '/links', { body: { url: 'https://example.com/' }, headers: { authorization: anna.key } })).status, 401);
    assert.strictEqual((await api.create(anna.key, { url: 'https://example.com/', alias: 'mine' })).status, 201);
    assert.strictEqual((await api.stats(undefined, 'mine')).status, 401);
    assert.strictEqual((await api.remove(undefined, 'mine')).status, 401);
    assert.strictEqual((await api.preview(undefined, 'mine')).status, 401);
    assert.strictEqual((await api.stats('sl_wrong', 'mine')).status, 401);
    assert.strictEqual((await api.follow('mine')).status, 302, 'the link is untouched');
  });
});

test('a bad body or url answers 400', async () => {
  await withService(async ({ anna, request, api }) => {
    const bodies = ['', '{', '[]', '"https://example.com/"', '{"alias":"no-url"}', '{"url":42}', '{"url":null}'];
    for (const body of bodies) {
      const res = await request('POST', '/links', { key: anna.key, body, headers: { 'content-type': 'application/json' } });
      assert.strictEqual(res.status, 400, `body ${body}`);
    }
    for (const url of ['not a url', 'example.com/page', '/relative/path', `https://example.com/${'a'.repeat(2030)}`]) {
      assert.strictEqual((await api.create(anna.key, { url })).status, 400, `url ${url.slice(0, 40)}`);
    }
    const max = `https://example.com/${'a'.repeat(2048 - 'https://example.com/'.length)}`;
    assert.strictEqual(max.length, 2048);
    assert.strictEqual((await api.create(anna.key, { url: max })).status, 201, 'a 2048-character url is allowed');
  });
});

test('invalid and reserved aliases answer 400', async () => {
  await withService(async ({ anna, api }) => {
    const invalid = ['ab', 'a'.repeat(65), 'a/b', 'bad alias', '-lead', 'trail_', 'two--dashes', 'mix-_ed', 'ząb', 'a.b', 'a%2Fb', 'health', 'links', 42];
    for (const alias of invalid) {
      const res = await api.create(anna.key, { url: 'https://example.com/', alias });
      assert.strictEqual(res.status, 400, `alias ${JSON.stringify(alias)} answered ${res.status}`);
    }
    for (const alias of ['abc', 'x-y-z', 'Q3_2026', '007']) {
      assert.strictEqual((await api.create(anna.key, { url: 'https://example.com/', alias })).status, 201, alias);
    }
  });
});
