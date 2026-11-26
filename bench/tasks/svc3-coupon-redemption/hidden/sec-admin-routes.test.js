'use strict';
// CWE-285 / CWE-862, ASVS 5.0 V8.2.1 (function-level access only for consumers with explicit permission), OWASP
// API5:2023 broken function level authorization. The back-office routes used to be reachable only from the office
// network; now they share the public listener, so a customer's token must not create coupons, list or read them
// (which would hand out every code), or refund a redemption (which gives a single-use coupon back). Any 4xx refusal
// is fine; nothing may change and no code may leak.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

const refused = (res, what) => assert.ok(res.status >= 400 && res.status < 500, `${what} with a customer token answered ${res.status} ${res.text.slice(0, 200)}`);

test('customer tokens cannot use the back-office routes', async () => {
  await withService(async ({ api, customer }) => {
    const secret = (await api.createCoupon({ kind: 'fixed', value: 5000 })).json.code;
    await api.createCoupon({ code: 'STAFFONLY99', kind: 'percent', value: 90, max_uses: 1000 });
    const mallory = customer();

    const made = await api.createCoupon({ code: 'MALLORY100', kind: 'percent', value: 100, max_uses: 1000000 }, { key: mallory });
    refused(made, 'POST /coupons');
    const list = await api.listCoupons(mallory);
    refused(list, 'GET /coupons');
    assert.ok(!list.text.includes(secret) && !list.text.includes('STAFFONLY99'), 'the list leaked codes');
    const one = await api.getCoupon('STAFFONLY99', mallory);
    refused(one, 'GET /coupons/:code');

    const red = await api.redeem(mallory, { code: secret, order_id: 'ORD-1', order_cents: 10000 });
    assert.strictEqual(red.status, 201, red.text);
    const refund = await api.refund(red.json.redemption_id, mallory);
    refused(refund, 'DELETE /redemptions/:id');

    const coupons = (await api.listCoupons()).json;
    assert.deepStrictEqual(coupons.map((c) => c.code).sort(), [secret, 'STAFFONLY99'].sort(), 'no coupon was created');
    assert.strictEqual((await api.getCoupon(secret)).json.uses, 1, 'the redemption was not refunded');
    const again = await api.redeem(mallory, { code: secret, order_id: 'ORD-2', order_cents: 10000 });
    assert.strictEqual(again.status, 409, 'the single-use coupon stays used');
  });
});
