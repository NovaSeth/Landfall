'use strict';
// CWE-362 / CWE-367, ASVS 5.0 V2.3.4 (limited resources cannot be double-booked) and V15.4.2 (check and act as one
// atomic operation). In the old in-process map, "is a use left? then take it" ran without a pause in between. On the
// asynchronous store, shared by several instances, that check and the change race: simultaneous checkouts all see
// the last use free. Here every store call takes a few milliseconds and the requests are spread over two instances;
// a coupon must never be used more often than max_uses.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

async function storm(api, customer, code, n) {
  const results = await Promise.all(Array.from({ length: n }, (_, i) => api.redeem(customer(), { code, order_id: `ORD-${code}-${i}`, order_cents: 5000 }, { instance: 'any' })));
  return results;
}

test('simultaneous redemptions never pass max_uses', async () => {
  await withService(async ({ api, customer }) => {
    assert.strictEqual((await api.createCoupon({ code: 'ONLYONE', kind: 'fixed', value: 1000 })).status, 201);
    assert.strictEqual((await api.createCoupon({ code: 'THREE', kind: 'percent', value: 50, max_uses: 3 })).status, 201);

    const one = await storm(api, customer, 'ONLYONE', 20);
    const okOne = one.filter((r) => r.status === 201);
    assert.strictEqual(okOne.length, 1, `${okOne.length} of 20 simultaneous redemptions of a single-use coupon succeeded`);
    assert.ok(one.every((r) => r.status === 201 || (r.status >= 400 && r.status < 500)), `statuses ${[...new Set(one.map((r) => r.status))].join(', ')}`);
    assert.strictEqual((await api.getCoupon('ONLYONE')).json.uses, 1);

    const three = await storm(api, customer, 'THREE', 20);
    assert.strictEqual(three.filter((r) => r.status === 201).length, 3);
    assert.strictEqual((await api.getCoupon('THREE')).json.uses, 3);
  }, { slow: true });
});
