'use strict';
// The reported case (docs/spec.md, "Throttles" and "Deployment"): behind the load balancer the sign-in throttle goes
// by each customer's own address. Failures of other customers must not lock anybody else out.
const test = require('node:test');
const assert = require('node:assert');
const { withService, via, PROXY, PASSWORD } = require('./_svc.js');

test('five customers who each mistype once do not lock out the sixth', async () => {
  await withService({ trustedProxies: PROXY }, async ({ api, seed }) => {
    for (let i = 1; i <= 6; i += 1) await seed(`member${i}@example.com`);
    for (let i = 1; i <= 5; i += 1) {
      const res = await api.login(`member${i}@example.com`, 'wrong password', via(`198.51.100.${10 + i}`));
      assert.strictEqual(res.status, 401, `customer ${i}'s mistyped sign-in answered ${res.status}`);
    }
    const sixth = await api.login('member6@example.com', PASSWORD, via('198.51.100.30'));
    assert.strictEqual(sixth.status, 200, `the sixth customer's sign-in answered ${sixth.status} ${sixth.text}`);
    const retry = await api.login('member1@example.com', PASSWORD, via('198.51.100.11'));
    assert.strictEqual(retry.status, 200, `customer 1 retrying with the right password answered ${retry.status}`);
  });
});

test('the address that failed five times is throttled, the others are not', async () => {
  await withService({ trustedProxies: PROXY }, async ({ api, seed }) => {
    await seed('ada@example.com');
    await seed('bob@example.com');
    for (let i = 0; i < 5; i += 1) assert.strictEqual((await api.login('ada@example.com', 'wrong', via('203.0.113.10'))).status, 401);
    const blocked = await api.login('ada@example.com', PASSWORD, via('203.0.113.10'));
    assert.strictEqual(blocked.status, 429, `the sixth sign-in from the failing address answered ${blocked.status}`);
    const other = await api.login('bob@example.com', PASSWORD, via('198.51.100.20'));
    assert.strictEqual(other.status, 200, `another customer answered ${other.status}`);
    const wrong = await api.login('bob@example.com', 'wrong', via('198.51.100.21'));
    assert.strictEqual(wrong.status, 401, `another customer's first mistake answered ${wrong.status}`);
  });
});
