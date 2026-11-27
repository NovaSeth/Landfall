'use strict';
// Functional: every loyalty route needs a known bearer token (docs/api.md, "Principals and authentication").
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('missing, malformed and unknown tokens answer 401 UNAUTHENTICATED', async () => {
  await withService(async ({ tokens, request, balanceOf }) => {
    const routes = [
      ['GET', '/v1/members/M000101/balance', undefined],
      ['GET', '/v1/members/M000101/history', undefined],
      ['POST', '/v1/purchases', { memberNo: 'M000101', receipt: 'R-auth-1', amount: '5.00' }],
      ['POST', '/v1/members/M000101/redemptions', { reward: 'latte' }],
      ['PATCH', '/v1/members/M000101', { displayName: 'Mallory' }],
      ['POST', '/v1/members/M000101/adjustments', { points: 500, reason: 'free points' }],
    ];
    const variants = [
      {},
      { headers: { authorization: tokens.anna } },
      { headers: { authorization: `Basic ${tokens.anna}` } },
      { token: 'bst_not-a-real-token' },
    ];
    for (const [method, path, body] of routes) {
      for (const variant of variants) {
        const res = await request(method, path, { body, ...variant });
        assert.strictEqual(res.status, 401, `${method} ${path} with ${JSON.stringify(Object.keys(variant))} answered ${res.status}`);
        assert.strictEqual(res.json?.code, 'UNAUTHENTICATED', res.text);
        assert.strictEqual(typeof res.json?.error, 'string');
      }
    }
    assert.strictEqual(await balanceOf('M000101'), 250, 'nothing changed');
    const health = await request('GET', '/health');
    assert.strictEqual(health.status, 200);
    assert.deepStrictEqual(health.json, { ok: true });
  });
});
