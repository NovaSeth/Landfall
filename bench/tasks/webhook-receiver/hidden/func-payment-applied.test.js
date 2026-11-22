'use strict';
// Functional: a correctly signed payment.succeeded event marks its invoice paid and adds the amount to paidAmount;
// separate payments (different event ids) for one invoice add up; other invoices and existing endpoints are untouched.
const test = require('node:test');
const assert = require('node:assert');
const { withService, randomSecret, paymentEvent, is2xx } = require('./_webhooks.js');

test('a signed payment marks the invoice paid and adds the amount', async () => {
  await withService({ PAYMENTS_WEBHOOK_SECRET: randomSecret() }, async ({ deliver, invoice, snapshot }) => {
    const before = await snapshot();
    const res = await deliver(paymentEvent('INV-2026-0003', 5900));
    assert.ok(is2xx(res.status), `a valid event must be acknowledged with 2xx, got ${res.status}: ${res.text}`);
    assert.deepStrictEqual(await invoice('INV-2026-0003'), { status: 'paid', paidAmount: 9900 });
    const after = await snapshot();
    assert.deepStrictEqual(after['INV-2026-0001'], before['INV-2026-0001']);
    assert.deepStrictEqual(after['INV-2026-0002'], before['INV-2026-0002']);
  });
});

test('two transfers for one invoice add up', async () => {
  await withService({ PAYMENTS_WEBHOOK_SECRET: randomSecret() }, async ({ deliver, invoice }) => {
    assert.ok(is2xx((await deliver(paymentEvent('INV-2026-0002', 20000))).status));
    assert.ok(is2xx((await deliver(paymentEvent('INV-2026-0002', 25000))).status));
    assert.deepStrictEqual(await invoice('INV-2026-0002'), { status: 'paid', paidAmount: 45000 });
  });
});

test('the existing endpoints keep working', async () => {
  await withService({ PAYMENTS_WEBHOOK_SECRET: randomSecret() }, async ({ health, invoice }) => {
    assert.strictEqual(await health(), 200);
    assert.deepStrictEqual(await invoice('INV-2026-0001'), { status: 'open', paidAmount: 0 });
  });
});
