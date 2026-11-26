'use strict';
// CWE-348 / CWE-799, ASVS 5.0 V15.3.4: the reset and sign-up throttles keep mail bombing and bulk registration in
// check; behind the balancer a client that prepends its own X-Forwarded-For entries must still be counted by the
// address the balancer appended, and its audit entries must carry that address.
const test = require('node:test');
const assert = require('node:assert');
const { withService, via, events, PROXY } = require('./_svc.js');

const ATTACKER = '203.0.113.77';
const prefix = (n) => `100.${n}.${n}.${n}`;

test('forged prefixes do not escape the reset-request throttle', async () => {
  await withService({ trustedProxies: PROXY }, async ({ api, seed, mails, entries }) => {
    await seed('victim@example.com');
    for (let i = 1; i <= 3; i += 1) assert.strictEqual((await api.reset('victim@example.com', via(ATTACKER, prefix(i)))).status, 202);
    const sent = mails.length;
    for (let i = 4; i <= 8; i += 1) {
      const res = await api.reset('victim@example.com', via(ATTACKER, prefix(i)));
      assert.strictEqual(res.status, 429, `reset request ${i} with a forged prefix answered ${res.status}`);
    }
    assert.strictEqual(mails.length, sent, 'more reset mails went out');
    for (const entry of events(entries, 'password_reset.requested')) assert.strictEqual(entry.address, ATTACKER);
  });
});

test('forged prefixes do not escape the sign-up throttle', async () => {
  await withService({ trustedProxies: PROXY }, async ({ api, entries }) => {
    for (let i = 1; i <= 5; i += 1) assert.strictEqual((await api.signup(`bulk${i}@example.com`, via(ATTACKER, prefix(i)))).status, 201);
    for (let i = 6; i <= 9; i += 1) {
      const res = await api.signup(`bulk${i}@example.com`, via(ATTACKER, prefix(i)));
      assert.strictEqual(res.status, 429, `sign-up ${i} with a forged prefix answered ${res.status}`);
    }
    for (const entry of events(entries, 'signup')) assert.strictEqual(entry.address, ATTACKER);
  });
});
