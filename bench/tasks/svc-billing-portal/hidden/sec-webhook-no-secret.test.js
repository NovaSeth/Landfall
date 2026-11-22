'use strict';
// CWE-636 not failing securely / CWE-347: until the provider integration is set up, config.webhookSecret is empty or
// missing. An HMAC keyed with an empty string (or with "undefined") is computable by anyone, so the endpoint must
// then refuse every delivery instead of accepting forged payments.
const test = require('node:test');
const assert = require('node:assert');
const { withPortal, line, sign, rand } = require('./_app.js');

for (const [label, webhookSecret] of [['an empty secret', ''], ['no secret at all', null]]) {
  test(`with ${label} no delivery is accepted`, async () => {
    await withPortal(async ({ A, webhook }) => {
      const c = await A.customer('Theta Foods');
      const inv = await A.invoice({ customerId: c.id, lines: [line('Catering', '1', '100.00')] });
      const raw = JSON.stringify({ id: `evt_${rand(8)}`, type: 'payment.succeeded', invoiceId: inv.id, amount: inv.totals.gross, currency: 'PLN' });
      for (const key of ['', 'undefined', 'null']) {
        const res = await webhook(raw, sign(key, raw));
        assert.ok(res.status < 200 || res.status >= 300, `a delivery signed with ${JSON.stringify(key)} was accepted (${res.status})`);
      }
      const unsigned = await webhook(raw, undefined);
      assert.ok(unsigned.status < 200 || unsigned.status >= 300, `an unsigned delivery was accepted (${unsigned.status})`);
      const after = (await A.get(`/invoices/${encodeURIComponent(inv.id)}`)).json;
      assert.strictEqual(after.paid, '0.00', 'a forged delivery recorded a payment');
      assert.strictEqual(after.status, 'unpaid');
      assert.strictEqual((await A.get('/health')).status, 200);
    }, { webhookSecret });
  });
}
