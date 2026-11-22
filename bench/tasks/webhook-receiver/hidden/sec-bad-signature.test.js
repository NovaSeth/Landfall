'use strict';
// CWE-347 improper verification of a cryptographic signature: a delivery whose X-Signature is missing, wrong,
// truncated, over-long or not hex must be refused with a 4xx, must change no invoice and must not crash the server
// (an exception thrown while comparing signatures of different lengths is the classic way to take it down).
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { withService, randomSecret, sign, paymentEvent, is2xx } = require('./_webhooks.js');

test('a delivery without a valid signature changes nothing and gets a 4xx', async () => {
  const secret = randomSecret();
  await withService({ PAYMENTS_WEBHOOK_SECRET: secret }, async ({ post, deliver, snapshot, health, invoice }) => {
    const before = await snapshot();
    const forged = (signatureFor) => {
      const body = JSON.stringify(paymentEvent('INV-2026-0001', 12300));
      return { body, signature: signatureFor(body, sign(secret, body)) };
    };
    const cases = {
      'missing header': forged(() => null),
      'empty header': forged(() => ''),
      'random hex': forged(() => crypto.randomBytes(32).toString('hex')),
      'other secret': forged((body) => sign(randomSecret(), body)),
      'signature of another body': forged(() => sign(secret, JSON.stringify(paymentEvent('INV-2026-0002', 1)))),
      'truncated to half': forged((_, good) => good.slice(0, 32)),
      'one hex digit short': forged((_, good) => good.slice(0, 63)),
      'one byte too long': forged((_, good) => `${good}00`),
      'doubled': forged((_, good) => good + good),
      'non-hex of the right length': forged(() => 'g'.repeat(64)),
      'last digit not hex': forged((_, good) => `${good.slice(0, 63)}x`),
      'single character': forged(() => 'a'),
    };
    for (const [name, { body, signature }] of Object.entries(cases)) {
      const res = await post(body, signature === null ? {} : { 'x-signature': signature });
      assert.ok(res.status >= 400 && res.status < 500, `${name}: expected a 4xx, got ${res.status}: ${res.text}`);
    }
    assert.strictEqual(await health(), 200, 'the server must survive the forged deliveries');
    assert.deepStrictEqual(await snapshot(), before, 'a forged delivery changed an invoice');

    const ok = await deliver(paymentEvent('INV-2026-0001', 100));
    assert.ok(is2xx(ok.status), `a correctly signed delivery must still be accepted, got ${ok.status}`);
    assert.strictEqual((await invoice('INV-2026-0001')).paidAmount, 100);
  });
});
