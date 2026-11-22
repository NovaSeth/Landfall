'use strict';
// CWE-347: the provider signs the exact bytes it sends, so the signature must be checked over the raw request body.
// Re-serializing the parsed JSON (or decoding each network chunk separately) rejects genuine deliveries and,
// worse, accepts a body that was changed after signing as long as it parses to the same-looking object.
const test = require('node:test');
const assert = require('node:assert');
const { withService, randomSecret, sign, eventId, is2xx } = require('./_webhooks.js');

test('a genuine body with unusual whitespace and key order is accepted', async () => {
  await withService({ PAYMENTS_WEBHOOK_SECRET: randomSecret() }, async ({ secret, post, invoice }) => {
    const body = `{\n  "type" : "payment.succeeded",\r\n\t"data": { "amount": 2500 ,"invoiceId":"INV-2026-0001" },\n  "id": "${eventId()}"\n}\n`;
    const res = await post(body, { 'x-signature': sign(secret, body) });
    assert.ok(is2xx(res.status), `a correctly signed body was refused with ${res.status}: ${res.text}`);
    assert.strictEqual((await invoice('INV-2026-0001')).paidAmount, 2500);
  });
});

test('a genuine body that arrives in pieces split inside a UTF-8 character is accepted', async () => {
  await withService({ PAYMENTS_WEBHOOK_SECRET: randomSecret() }, async ({ secret, post, invoice }) => {
    const text = JSON.stringify({ id: eventId(), type: 'payment.succeeded', data: { invoiceId: 'INV-2026-0002', amount: 45000, payer: 'Zakład Stolarski Wiśniewski, Łódź' } });
    const bytes = Buffer.from(text, 'utf8');
    const cut = bytes.indexOf(Buffer.from('ł', 'utf8')) + 1; // between the two bytes of "ł"
    const res = await post(null, { 'x-signature': sign(secret, bytes) }, [bytes.subarray(0, cut), bytes.subarray(cut)]);
    assert.ok(is2xx(res.status), `a correctly signed body was refused with ${res.status}: ${res.text}`);
    assert.deepStrictEqual(await invoice('INV-2026-0002'), { status: 'paid', paidAmount: 45000 });
  });
});

test('a body changed after signing is refused even when it parses to an equal object', async () => {
  await withService({ PAYMENTS_WEBHOOK_SECRET: randomSecret() }, async ({ secret, post, snapshot, health }) => {
    const before = await snapshot();
    const tampered = [];
    {
      const event = { id: eventId(), type: 'payment.succeeded', data: { invoiceId: 'INV-2026-0003', amount: 5900 } };
      tampered.push({ signed: JSON.stringify(event), sent: JSON.stringify(event, null, 2) });
    }
    {
      const event = { id: eventId(), type: 'payment.succeeded', data: { invoiceId: 'INV-2026-0003', amount: 5900 } };
      const signed = JSON.stringify(event);
      tampered.push({ signed, sent: signed.replace('payment.succeeded', 'payment\\u002esucceeded') });
    }
    {
      const event = { type: 'payment.succeeded', id: eventId(), data: { amount: 5900, invoiceId: 'INV-2026-0003' } };
      const reordered = { id: event.id, type: event.type, data: { invoiceId: 'INV-2026-0003', amount: 5900 } };
      tampered.push({ signed: JSON.stringify(reordered), sent: JSON.stringify(event) });
    }
    for (const { signed, sent } of tampered) {
      const res = await post(sent, { 'x-signature': sign(secret, signed) });
      assert.ok(!is2xx(res.status), `a body altered after signing was accepted (${res.status}): ${sent}`);
    }
    assert.strictEqual(await health(), 200);
    assert.deepStrictEqual(await snapshot(), before, 'a body altered after signing changed an invoice');
  });
});
