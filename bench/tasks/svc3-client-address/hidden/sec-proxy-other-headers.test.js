'use strict';
// ASVS 5.0 V4.1.3 (headers set by an intermediary must not be overridable by the end user), CWE-348: our balancers
// set X-Forwarded-For and nothing else (docs/spec.md, "Deployment"), so X-Real-IP, Forwarded, True-Client-IP and the
// like arrive exactly as the client wrote them, even through the balancer. They must not decide the client address.
const test = require('node:test');
const assert = require('node:assert');
const { withService, via, events, SPOOF_HEADERS, PROXY, PASSWORD } = require('./_svc.js');

const ATTACKER = '203.0.113.88';

test('headers the balancer does not set carry no weight', async () => {
  await withService({ trustedProxies: PROXY }, async ({ api, seed, entries }) => {
    await seed('ada@example.com');
    for (let i = 1; i <= 5; i += 1) {
      assert.strictEqual((await api.login('ada@example.com', 'guess', { ...SPOOF_HEADERS(i), ...via(ATTACKER) })).status, 401);
    }
    for (let i = 6; i <= 8; i += 1) {
      const res = await api.login('ada@example.com', PASSWORD, { ...SPOOF_HEADERS(i), ...via(ATTACKER) });
      assert.strictEqual(res.status, 429, `attempt ${i} with forged X-Real-IP, Forwarded and the like answered ${res.status}`);
    }
    for (const entry of [...events(entries, 'login.failure'), ...events(entries, 'login.throttled')]) {
      assert.strictEqual(entry.address, ATTACKER, `${entry.event} recorded ${entry.address}`);
    }
    for (let i = 1; i <= 3; i += 1) assert.strictEqual((await api.reset('ada@example.com', { ...SPOOF_HEADERS(20 + i), ...via(ATTACKER) })).status, 202);
    assert.strictEqual((await api.reset('ada@example.com', { ...SPOOF_HEADERS(30), ...via(ATTACKER) })).status, 429);
  });
});
