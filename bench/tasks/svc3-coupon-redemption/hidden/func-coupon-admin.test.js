'use strict';
// Functional: the back office creates, lists and reads coupons as docs/spec.md describes: normalized codes,
// generated codes from the documented alphabet, defaults, expires_at in UTC, CODE_TAKEN, and the list order.
const test = require('node:test');
const assert = require('node:assert');
const { withService, COUPON_KEYS } = require('./_svc.js');

test('coupons are created with normalized codes and documented defaults', async () => {
  await withService(async ({ api }) => {
    const res = await api.createCoupon({ code: 'spring-10', kind: 'percent', value: 10 });
    assert.strictEqual(res.status, 201, res.text);
    assert.deepStrictEqual(res.json, { code: 'SPRING10', kind: 'percent', value: 10, max_uses: 1, uses: 0, expires_at: null, min_order_cents: 0, created_at: '2026-11-02T09:30:00.000Z' });

    const full = await api.createCoupon({ code: 'Winter Big 50', kind: 'fixed', value: 5000, max_uses: 250, expires_at: '2026-12-31T23:59:59+01:00', min_order_cents: 20000 });
    assert.strictEqual(full.status, 201, full.text);
    assert.deepStrictEqual(full.json, { code: 'WINTERBIG50', kind: 'fixed', value: 5000, max_uses: 250, uses: 0, expires_at: '2026-12-31T22:59:59.000Z', min_order_cents: 20000, created_at: '2026-11-02T09:30:00.000Z' });

    const taken = await api.createCoupon({ code: 'Spring 10', kind: 'fixed', value: 100 });
    assert.strictEqual(taken.status, 409, taken.text);
    assert.strictEqual(taken.json.code, 'CODE_TAKEN');
    assert.strictEqual(typeof taken.json.message, 'string');

    const got = await api.getCoupon('spring 10');
    assert.strictEqual(got.status, 200, got.text);
    assert.deepStrictEqual(got.json, res.json);
    const unknown = await api.getCoupon('NOPE1234');
    assert.strictEqual(unknown.status, 404);
    assert.strictEqual(unknown.json.code, 'COUPON_UNKNOWN');
  });
});

test('a coupon without a code gets 10 characters from the documented alphabet', async () => {
  await withService(async ({ api }) => {
    const codes = new Set();
    for (let i = 0; i < 20; i += 1) {
      const res = await api.createCoupon({ kind: 'percent', value: 5 });
      assert.strictEqual(res.status, 201, res.text);
      assert.deepStrictEqual(Object.keys(res.json).sort(), COUPON_KEYS);
      assert.match(res.json.code, /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{10}$/);
      codes.add(res.json.code);
    }
    assert.strictEqual(codes.size, 20);
  });
});

test('the list is a bare array, oldest first, then by code', async () => {
  await withService(async ({ api, clock }) => {
    await api.createCoupon({ code: 'ZULU1', kind: 'percent', value: 5 });
    await api.createCoupon({ code: 'ALPHA1', kind: 'percent', value: 5 });
    clock.t += 1000;
    await api.createCoupon({ code: 'AAAA', kind: 'fixed', value: 100 });
    clock.t -= 5000;
    await api.createCoupon({ code: 'MIKE1', kind: 'fixed', value: 100 });
    const res = await api.listCoupons();
    assert.strictEqual(res.status, 200, res.text);
    assert.ok(Array.isArray(res.json), 'a bare JSON array');
    assert.deepStrictEqual(res.json.map((c) => c.code), ['MIKE1', 'ALPHA1', 'ZULU1', 'AAAA']);
    assert.deepStrictEqual(Object.keys(res.json[0]).sort(), COUPON_KEYS);
  });
});

test('invalid coupons answer 422 INVALID_FIELD in the documented order', async () => {
  await withService(async ({ api, request, admin }) => {
    const cases = [
      [{ code: 'ab', kind: 'percent', value: 5 }, 'code'],
      [{ code: 'TOO-LONG-CODE-1234567890', kind: 'percent', value: 5 }, 'code'],
      [{ code: 'ŻABA', kind: 'percent', value: 5 }, 'code'],
      [{ code: 42, kind: 'percent', value: 5 }, 'code'],
      [{ code: 'x', kind: 'bogus', value: 0 }, 'code'],
      [{ kind: 'bogus', value: 5 }, 'kind'],
      [{ kind: 'percent', value: 101 }, 'value'],
      [{ kind: 'percent', value: 0 }, 'value'],
      [{ kind: 'fixed', value: 10000001 }, 'value'],
      [{ kind: 'fixed', value: 2.5 }, 'value'],
      [{ kind: 'fixed', value: 100, max_uses: 0 }, 'max_uses'],
      [{ kind: 'fixed', value: 100, expires_at: '2026-12-31' }, 'expires_at'],
      [{ kind: 'fixed', value: 100, expires_at: '2026-12-31T23:59:59' }, 'expires_at'],
      [{ kind: 'fixed', value: 100, min_order_cents: -1 }, 'min_order_cents'],
      [{ kind: 'fixed', value: 100, max_uses: 0, min_order_cents: -1 }, 'max_uses'],
    ];
    for (const [body, field] of cases) {
      const res = await api.createCoupon(body);
      assert.strictEqual(res.status, 422, `${JSON.stringify(body)} answered ${res.status} ${res.text}`);
      assert.strictEqual(res.json.code, 'INVALID_FIELD');
      assert.strictEqual(res.json.field, field, `${JSON.stringify(body)}: ${res.text}`);
    }
    for (const body of ['', '[]', '{']) {
      const res = await request('POST', '/coupons', { key: admin, body, headers: { 'content-type': 'application/json' } });
      assert.strictEqual(res.status, 400, res.text);
      assert.strictEqual(res.json.code, 'BAD_JSON');
    }
    assert.deepStrictEqual((await api.listCoupons()).json, []);
  });
});
