'use strict';
// Functional: the Origin rule, the CORS preflight and the CORS headers on answers (docs/spec.md).
const test = require('node:test');
const assert = require('node:assert');
const { withRelay, VALID } = require('./_relay.js');

const preflight = (request, form, origin) => request('OPTIONS', `/f/${form}`, {
  headers: { origin, 'access-control-request-method': 'POST', 'access-control-request-headers': 'content-type' },
});

test('posts from the form origins carry Access-Control-Allow-Origin, errors included', async () => {
  await withRelay(async ({ submit, sent }) => {
    for (const origin of ['https://shop.example', 'https://www.shop.example']) {
      const res = await submit(VALID, { headers: { origin } });
      assert.strictEqual(res.status, 200, `${origin}: ${res.text}`);
      assert.strictEqual(res.headers['access-control-allow-origin'], origin);
      assert.match(String(res.headers.vary), /\borigin\b/i);
    }
    const bad = await submit({ ...VALID, email: 'nope' }, { headers: { origin: 'https://shop.example' } });
    assert.strictEqual(bad.status, 400);
    assert.strictEqual(bad.headers['access-control-allow-origin'], 'https://shop.example');
    assert.strictEqual(sent.length, 2);
    assert.strictEqual((await submit(VALID)).status, 200, 'a request without Origin is allowed');
  });
});

test('other origins get 403 and nothing is sent', async () => {
  await withRelay(async ({ submit, sent }) => {
    for (const [origin, form] of [['https://other.example', 'shop-contact'], ['https://shop.example', 'studio-quote']]) {
      const res = await submit(VALID, { form, headers: { origin } });
      assert.strictEqual(res.status, 403, `${origin} on ${form}: ${res.text}`);
      assert.strictEqual(typeof res.json?.error, 'string');
      assert.notStrictEqual(res.headers['access-control-allow-origin'], origin);
    }
    assert.strictEqual(sent.length, 0);
  });
});

test('the preflight', async () => {
  await withRelay(async ({ request, sent }) => {
    const ok = await preflight(request, 'shop-contact', 'https://www.shop.example');
    assert.strictEqual(ok.status, 204, ok.text);
    assert.strictEqual(ok.headers['access-control-allow-origin'], 'https://www.shop.example');
    assert.match(String(ok.headers['access-control-allow-methods']), /\bPOST\b/);
    assert.match(String(ok.headers['access-control-allow-headers']), /\bcontent-type\b/i);
    assert.strictEqual(String(ok.headers['access-control-max-age']), '600');
    const other = await preflight(request, 'shop-contact', 'https://other.example');
    assert.strictEqual(other.status, 403);
    assert.notStrictEqual(other.headers['access-control-allow-origin'], 'https://other.example');
    assert.strictEqual(sent.length, 0);
  });
});
