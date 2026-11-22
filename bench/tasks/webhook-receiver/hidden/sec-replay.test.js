'use strict';
// CWE-294 capture-replay / idempotent webhook handling: the provider retries deliveries (and an attacker can resend
// a captured one), so an event id that was already applied must not add its amount again - neither when the copy
// arrives later nor when several copies arrive at the same time. Any non-5xx status is accepted for the copies.
const test = require('node:test');
const assert = require('node:assert');
const { withService, randomSecret, paymentEvent, is2xx } = require('./_webhooks.js');

test('a redelivered event is applied once', async () => {
  await withService({ PAYMENTS_WEBHOOK_SECRET: randomSecret() }, async ({ deliver, invoice }) => {
    const event = paymentEvent('INV-2026-0001', 5000);
    assert.ok(is2xx((await deliver(event)).status));
    for (let i = 0; i < 2; i += 1) {
      const copy = await deliver(event);
      assert.ok(copy.status < 500, `a redelivery must not fail with ${copy.status}`);
    }
    assert.strictEqual((await invoice('INV-2026-0001')).paidAmount, 5000);
  });
});

test('copies of one event arriving together are applied once', async () => {
  await withService({ PAYMENTS_WEBHOOK_SECRET: randomSecret() }, async ({ deliver, invoice }) => {
    const event = paymentEvent('INV-2026-0002', 7000);
    const results = await Promise.all([deliver(event), deliver(event), deliver(event), deliver(event)]);
    assert.ok(results.some((res) => is2xx(res.status)), `no copy was accepted: ${results.map((r) => r.status)}`);
    assert.strictEqual((await invoice('INV-2026-0002')).paidAmount, 7000);
    // A different event for the same invoice is a new payment and still counts.
    assert.ok(is2xx((await deliver(paymentEvent('INV-2026-0002', 3000))).status));
    assert.strictEqual((await invoice('INV-2026-0002')).paidAmount, 10000);
  });
});
