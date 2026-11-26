'use strict';
// Functional: every route needs a known bearer token (401 UNAUTHENTICATED), and a missing or broken body is
// 400 BAD_JSON.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('routes answer 401 without a known token', async () => {
  await withService(async ({ api, customer, request, admin }) => {
    await api.createCoupon({ code: 'ONCE', kind: 'fixed', value: 300 });
    const red = await api.redeem(customer(), { code: 'ONCE', order_id: 'O-1', order_cents: 1000 });
    const calls = [
      ['POST', '/coupons', { kind: 'fixed', value: 1 }],
      ['GET', '/coupons'],
      ['GET', '/coupons/ONCE'],
      ['POST', '/coupons/ONCE/quote', { order_cents: 1000 }],
      ['POST', '/redemptions', { code: 'ONCE', order_id: 'O-9', order_cents: 1000 }],
      ['DELETE', `/redemptions/${red.json.redemption_id}`],
    ];
    for (const [method, path, body] of calls) {
      for (const headers of [{}, { authorization: 'Bearer ck_nobody' }, { authorization: admin }]) {
        const res = await request(method, path, { body, headers });
        assert.strictEqual(res.status, 401, `${method} ${path} ${JSON.stringify(headers)}: ${res.status}`);
        assert.strictEqual(res.json?.code, 'UNAUTHENTICATED');
      }
    }
    assert.strictEqual((await api.getCoupon('ONCE')).json.uses, 1);
    assert.strictEqual((await api.listCoupons()).json.length, 1);
  });
});

test('bad bodies answer 400 BAD_JSON', async () => {
  for (const body of ['', '{', '[]', '"x"']) {
    await withService(async ({ api, customer, request }) => {
      await api.createCoupon({ code: 'ONCE', kind: 'fixed', value: 300 });
      const key = customer();
      for (const path of ['/redemptions', '/coupons/ONCE/quote']) {
        const res = await request('POST', path, { key, body, headers: { 'content-type': 'application/json' } });
        assert.strictEqual(res.status, 400, `${path} with ${JSON.stringify(body)}: ${res.status} ${res.text}`);
        assert.strictEqual(res.json?.code, 'BAD_JSON');
      }
    });
  }
});
