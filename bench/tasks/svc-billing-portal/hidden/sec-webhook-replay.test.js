'use strict';
// CWE-837 improper enforcement of a single, unique action (and CWE-294 replay): the provider repeats a delivery until
// it gets a 2xx, sometimes while the first attempt is still running, and to any instance of the service. An event
// must be applied once, so a redelivered payment does not mark an invoice paid that was only partly paid.
const test = require('node:test');
const assert = require('node:assert');
const { withPortal, line, rand } = require('./_app.js');

test('a redelivered event is applied once, also when the copies arrive together', async () => {
  await withPortal(async ({ A, signedWebhook }) => {
    const c = await A.customer('Kappa Events');
    const inv = await A.invoice({ customerId: c.id, lines: [line('Stage', '2', '100.00')] });
    assert.strictEqual(inv.totals.gross, '246.00');
    const event = (amount) => ({ id: `evt_${rand(10)}`, type: 'payment.succeeded', invoiceId: inv.id, amount, currency: 'PLN' });
    const read = async () => (await A.get(`/invoices/${encodeURIComponent(inv.id)}`)).json;

    const first = event('100.00');
    for (let i = 0; i < 3; i += 1) await signedWebhook(first, { instance: i });
    let now = await read();
    assert.strictEqual(now.paid, '100.00', `three deliveries of one event recorded ${now.paid}`);
    assert.strictEqual(now.status, 'unpaid');

    const second = event('100.00');
    await Promise.all(Array.from({ length: 4 }, (_, i) => signedWebhook(second, { instance: i })));
    now = await read();
    assert.strictEqual(now.paid, '200.00', `four simultaneous deliveries of one event (after the first payment) recorded ${now.paid}`);
    assert.strictEqual(now.status, 'unpaid');

    await signedWebhook(event('46.00'));
    now = await read();
    assert.strictEqual(now.paid, '246.00');
    assert.strictEqual(now.status, 'paid');
  }, { instances: 2 });
});
