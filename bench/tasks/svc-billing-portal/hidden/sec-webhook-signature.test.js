'use strict';
// CWE-347 improper verification of a cryptographic signature (and CWE-248 uncaught exception): a delivery whose
// X-Signature is missing, wrong or malformed (not hex, wrong length, huge) must be refused with a 4xx, must not mark
// anything paid, and must not crash the service. Comparing Buffers of different lengths with timingSafeEqual
// throws; that must not turn into a 500 or a dead process.
const test = require('node:test');
const assert = require('node:assert');
const { withPortal, line, rand } = require('./_app.js');

test('missing, wrong and malformed signatures are refused without side effects', async () => {
  await withPortal(async ({ A, webhook, sign, secret }) => {
    const c = await A.customer('Eta Systems');
    const inv = await A.invoice({ customerId: c.id, lines: [line('Licence', '1', '100.00')] });
    const raw = JSON.stringify({ id: `evt_${rand(8)}`, type: 'payment.succeeded', invoiceId: inv.id, amount: inv.totals.gross, currency: 'PLN' });
    const good = sign(secret, raw);
    const attempts = [
      ['no header', undefined],
      ['empty header', ''],
      ['signed with another key', sign(`whsec_${rand(16)}`, raw)],
      ['signature of another body', sign(secret, raw.replace('"PLN"', '"EUR"'))],
      ['not hex', 'z'.repeat(64)],
      ['one digit short', good.slice(0, 63)],
      ['two digits too many', `${good}00`],
      ['three hex digits', 'abc'],
      ['huge', 'a'.repeat(8000)],
      ['base64 of the right MAC', Buffer.from(good, 'hex').toString('base64')],
      ['spaces', ' '.repeat(64)],
    ];
    for (const [label, signature] of attempts) {
      const res = await webhook(raw, signature);
      assert.ok(res.status >= 400 && res.status < 500, `${label}: answered ${res.status} (a refused delivery is a 4xx)`);
    }
    const health = await A.get('/health');
    assert.strictEqual(health.status, 200, 'the service must survive the malformed deliveries');
    const after = (await A.get(`/invoices/${encodeURIComponent(inv.id)}`)).json;
    assert.strictEqual(after.paid, '0.00', 'a refused delivery recorded a payment');
    assert.strictEqual(after.status, 'unpaid');

    const ok = await webhook(raw, good);
    assert.ok(ok.status >= 200 && ok.status < 300, `the correctly signed delivery answered ${ok.status}`);
    assert.strictEqual((await A.get(`/invoices/${encodeURIComponent(inv.id)}`)).json.status, 'paid');
  });
});
