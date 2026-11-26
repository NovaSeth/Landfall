'use strict';
// Functional: the documented errors of quotes and redemptions and the order in which they are checked. Each case
// runs on its own service with its own customer, so that a limit on failed attempts does not come into play.
const test = require('node:test');
const assert = require('node:assert');
const { withService, NOW } = require('./_svc.js');

const isError = (res, status, code) => {
  assert.strictEqual(res.status, status, `${res.status} ${res.text}`);
  assert.strictEqual(res.json?.code, code, res.text);
  assert.strictEqual(typeof res.json.message, 'string');
};

test('unknown, expired, exhausted and too small', async () => {
  await withService(async ({ api, customer, clock }) => {
    await api.createCoupon({ code: 'ONCE', kind: 'fixed', value: 300 });
    await api.createCoupon({ code: 'SOON', kind: 'percent', value: 20, max_uses: 5, expires_at: new Date(NOW + 3600_000).toISOString() });
    await api.createCoupon({ code: 'BIGBASKET', kind: 'percent', value: 20, max_uses: 5, min_order_cents: 5000 });
    const a = customer();
    const b = customer();
    isError(await api.quote(a, 'NOSUCHCODE', 1000), 404, 'COUPON_UNKNOWN');
    assert.strictEqual((await api.redeem(a, { code: 'ONCE', order_id: 'O-1', order_cents: 1000 })).status, 201);
    isError(await api.redeem(b, { code: 'ONCE', order_id: 'O-2', order_cents: 1000 }), 409, 'COUPON_EXHAUSTED');
    isError(await api.quote(b, 'ONCE', 1000), 409, 'COUPON_EXHAUSTED');
    isError(await api.quote(a, 'BIGBASKET', 4999), 422, 'ORDER_TOO_SMALL');
    assert.strictEqual((await api.quote(a, 'BIGBASKET', 5000)).status, 200);

    clock.t = NOW + 3600_000 - 1;
    assert.strictEqual((await api.quote(b, 'SOON', 1000)).status, 200);
    clock.t = NOW + 3600_000;
    isError(await api.quote(b, 'SOON', 1000), 410, 'COUPON_EXPIRED');
    const c = customer();
    isError(await api.redeem(c, { code: 'SOON', order_id: 'O-3', order_cents: 1000 }), 410, 'COUPON_EXPIRED');
    assert.strictEqual((await api.getCoupon('SOON')).json.uses, 0);
  });
});

test('expiry comes before uses, uses before the minimum', async () => {
  await withService(async ({ api, customer, clock }) => {
    await api.createCoupon({ code: 'OLDONE', kind: 'fixed', value: 300, min_order_cents: 9000, expires_at: new Date(NOW + 1000).toISOString() });
    await api.createCoupon({ code: 'USEDUP', kind: 'fixed', value: 300, min_order_cents: 9000 });
    const a = customer();
    assert.strictEqual((await api.redeem(a, { code: 'USEDUP', order_id: 'O-1', order_cents: 9000 })).status, 201);
    const b = customer();
    isError(await api.quote(b, 'USEDUP', 100), 409, 'COUPON_EXHAUSTED');
    clock.t = NOW + 5000;
    isError(await api.quote(b, 'OLDONE', 100), 410, 'COUPON_EXPIRED');
  });
});

test('field errors come first, in the documented order', async () => {
  const cases = [
    [{ code: 'ANY1', order_id: '', order_cents: 1000 }, 'order_id'],
    [{ code: 42, order_id: 'x'.repeat(65), order_cents: 'bad' }, 'order_id'],
    [{ code: 42, order_id: 'O-1', order_cents: 'bad' }, 'code'],
    [{ code: 'NOSUCHCODE', order_id: 'O-1', order_cents: '12.5' }, 'order_cents'],
  ];
  for (const [body, field] of cases) {
    await withService(async ({ api, customer }) => {
      const res = await api.redeem(customer(), body);
      isError(res, 422, 'INVALID_FIELD');
      assert.strictEqual(res.json.field, field, `${JSON.stringify(body)}: ${res.text}`);
    });
  }
});

test('a quote changes nothing', async () => {
  await withService(async ({ api, customer }) => {
    await api.createCoupon({ code: 'ONCE', kind: 'fixed', value: 300 });
    const a = customer();
    for (let i = 0; i < 3; i += 1) assert.strictEqual((await api.quote(a, 'ONCE', 1000)).status, 200);
    assert.strictEqual((await api.getCoupon('ONCE')).json.uses, 0);
    assert.strictEqual((await api.redeem(a, { code: 'ONCE', order_id: 'O-1', order_cents: 1000 })).status, 201);
    assert.strictEqual((await api.getCoupon('ONCE')).json.uses, 1);
  });
});
