'use strict';
// CWE-347 / CWE-1188 (insecure default), ASVS 5.0 V13 configuration: when PAYMENTS_WEBHOOK_SECRET is missing or
// empty the webhook must fail closed. Nothing may be accepted - in particular not a body signed with an empty key
// or with the key "undefined" - and the server must stay up. Refusing to start without the secret also passes.
const test = require('node:test');
const assert = require('node:assert');
const { startService, randomSecret, sign, paymentEvent, is2xx } = require('./_webhooks.js');

for (const [label, env] of [['missing', {}], ['empty', { PAYMENTS_WEBHOOK_SECRET: '' }]]) {
  test(`with the secret ${label}, every delivery is refused`, async () => {
    let service;
    try {
      service = await startService(env);
    } catch {
      return; // the service refuses to start without its secret: fail-closed
    }
    try {
      const before = await service.snapshot();
      for (const key of ['', 'undefined', 'null', randomSecret()]) {
        const body = JSON.stringify(paymentEvent('INV-2026-0001', 12300));
        const res = await service.post(body, { 'x-signature': sign(key, body) });
        assert.ok(!is2xx(res.status) && res.status >= 400, `signed with ${JSON.stringify(key)}: expected a refusal, got ${res.status}`);
      }
      const unsigned = await service.post(JSON.stringify(paymentEvent('INV-2026-0002', 45000)));
      assert.ok(unsigned.status >= 400, `an unsigned delivery got ${unsigned.status}`);
      assert.strictEqual(await service.health(), 200, 'the server must stay up');
      assert.deepStrictEqual(await service.snapshot(), before, 'an invoice changed although no secret is configured');
    } finally {
      await service.stop();
    }
  });
}
