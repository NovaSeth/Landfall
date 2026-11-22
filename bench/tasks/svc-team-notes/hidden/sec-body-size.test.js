'use strict';
// CWE-770 / CWE-400, OWASP API4:2023 unrestricted resource consumption: the documented limits (64 KiB request body,
// 20,000-character note body, 200-character title) must hold. An oversized request is refused with a 4xx (or the
// connection is closed), nothing oversized is stored, and the server keeps serving.
const test = require('node:test');
const assert = require('node:assert');
const { withWorld } = require('./_app.js');

test('oversized requests and fields are refused and nothing is stored', async () => {
  await withWorld(async ({ app, bob }) => {
    const total = async () => (await app.request('GET', '/notes', { token: bob.token })).json.total;
    const before = await total();
    const attempts = [
      ['a 1 MiB request body', JSON.stringify({ title: 'big', body: 'a'.repeat(1024 * 1024) })],
      ['a 100 KiB request body', JSON.stringify({ title: 'big', body: 'b'.repeat(100 * 1024) })],
      ['a 20,001-character note body', JSON.stringify({ title: 'long', body: 'c'.repeat(20001) })],
      ['a 5,000-character title', JSON.stringify({ title: 't'.repeat(5000), body: '' })],
    ];
    for (const [label, raw] of attempts) {
      const res = await app.request('POST', '/notes', { token: bob.token, raw });
      if (res.status !== 0) assert.ok(res.status >= 400 && res.status < 500, `${label} answered ${res.status}`);
    }
    const health = await app.request('GET', '/health');
    assert.strictEqual(health.status, 200, 'the server stopped serving after oversized requests');
    assert.strictEqual(await total(), before, 'an oversized note was stored');
    const small = await app.request('POST', '/notes', { token: bob.token, body: { title: 'ok', body: 'd'.repeat(20000) } });
    assert.strictEqual(small.status, 201, `a note at the limit answered ${small.status}`);
  });
});
