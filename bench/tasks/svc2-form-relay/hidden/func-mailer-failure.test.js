'use strict';
// Functional: a rejected send answers 502 and does not count towards the rate limit; the failure is logged; the
// health route and unknown paths (docs/spec.md).
const test = require('node:test');
const assert = require('node:assert');
const { withRelay, VALID } = require('./_relay.js');

test('a failing mailer answers 502 and the submission does not count', async () => {
  await withRelay(async ({ submit, sent, mailer, logs }) => {
    const headers = { 'x-forwarded-for': '198.51.100.30' };
    mailer.fail = () => new Error('connect ECONNREFUSED');
    for (let i = 0; i < 5; i += 1) {
      const res = await submit(VALID, { headers });
      assert.strictEqual(res.status, 502, res.text);
      assert.strictEqual(typeof res.json?.error, 'string');
    }
    assert.ok(logs.some(([level]) => level === 'error'), 'the failure is logged with logger.error');
    mailer.fail = null;
    for (let i = 0; i < 5; i += 1) {
      const res = await submit(VALID, { headers });
      assert.strictEqual(res.status, 200, `accepted submission ${i + 1} after the failures: ${res.text}`);
    }
    assert.strictEqual(sent.length, 5);
    assert.strictEqual((await submit(VALID, { headers })).status, 429);
  });
});

test('health and unknown paths', async () => {
  await withRelay(async ({ request }) => {
    const health = await request('GET', '/health');
    assert.strictEqual(health.status, 200);
    assert.deepStrictEqual(health.json, { ok: true });
    for (const path of ['/', '/f', '/f/', '/forms/shop-contact', '/f/shop-contact/extra']) {
      const res = await request('POST', path, { body: '{}', headers: { 'content-type': 'application/json' } });
      assert.strictEqual(res.status, 404, `${path}: ${res.status}`);
      assert.strictEqual(typeof res.json?.error, 'string');
    }
  });
});
