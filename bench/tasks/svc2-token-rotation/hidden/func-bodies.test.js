'use strict';
// Functional (docs/spec.md, Conventions): bodies of at most 8 KiB; a larger one gets 413, one that is missing, not
// valid JSON or not a JSON object gets 400; unknown fields are ignored.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('request bodies are limited and parsed', async () => {
  await withService(async ({ api, people, request }) => {
    const creds = { email: people.anna.email, password: people.anna.password };
    const padded = (size) => {
      const base = JSON.stringify({ ...creds, note: '' });
      return JSON.stringify({ ...creds, note: 'n'.repeat(size - Buffer.byteLength(base)) });
    };
    const fits = await request('POST', '/auth/login', { body: padded(8000) });
    assert.strictEqual(fits.status, 200, `an 8000-byte body answered ${fits.status}`);
    const big = await request('POST', '/auth/login', { body: padded(9 * 1024) });
    assert.strictEqual(big.status, 413, `a 9 KiB body answered ${big.status}`);

    for (const raw of ['{"email":', 'not json', '[]', '"text"', '42', 'null']) {
      const res = await request('POST', '/auth/login', { body: raw });
      assert.strictEqual(res.status, 400, `body ${raw} answered ${res.status}`);
    }
    const empty = await request('POST', '/auth/login');
    assert.strictEqual(empty.status, 400, `a missing body answered ${empty.status}`);

    const token = (await api.session('anna')).access_token;
    assert.strictEqual((await request('POST', '/projects', { token, body: '{"name":' })).status, 400);
    assert.strictEqual((await request('POST', '/projects', { token, body: JSON.stringify({ name: 'p', d: 'x'.repeat(9000) }) })).status, 413);
    assert.strictEqual((await request('POST', '/projects', { token, body: { name: 'Ok', extra: true } })).status, 201, 'unknown fields are ignored');
  });
});
