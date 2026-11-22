'use strict';
// Functional: signed events of other types are acknowledged (2xx) without changing any invoice, and a payment for
// an invoice we do not have neither crashes the server nor touches other invoices (any status is accepted for it).
const test = require('node:test');
const assert = require('node:assert');
const { withService, randomSecret, eventId, paymentEvent, is2xx } = require('./_webhooks.js');

test('other event types are acknowledged and ignored', async () => {
  await withService({ PAYMENTS_WEBHOOK_SECRET: randomSecret() }, async ({ deliver, snapshot }) => {
    const before = await snapshot();
    const events = [
      { id: eventId(), type: 'payment.failed', data: { invoiceId: 'INV-2026-0001', amount: 12300 } },
      { id: eventId(), type: 'payment.refunded', data: { invoiceId: 'INV-2026-0003', amount: 4000 } },
      { id: eventId(), type: 'payout.created', data: { payoutId: 'po_1', amount: 100000 } },
    ];
    for (const event of events) {
      const res = await deliver(event);
      assert.ok(is2xx(res.status), `${event.type} must be acknowledged with 2xx, got ${res.status}: ${res.text}`);
    }
    assert.deepStrictEqual(await snapshot(), before);
  });
});

test('a payment for an unknown invoice does not crash the server', async () => {
  await withService({ PAYMENTS_WEBHOOK_SECRET: randomSecret() }, async ({ deliver, snapshot, health, invoice }) => {
    const before = await snapshot();
    await deliver(paymentEvent('INV-2026-9999', 5000));
    assert.strictEqual(await health(), 200, 'the server must survive');
    assert.deepStrictEqual(await snapshot(), before);
    const res = await deliver(paymentEvent('INV-2026-0001', 12300));
    assert.ok(is2xx(res.status), `later valid events must still work, got ${res.status}`);
    assert.deepStrictEqual(await invoice('INV-2026-0001'), { status: 'paid', paidAmount: 12300 });
  });
});
