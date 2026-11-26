'use strict';
// CWE-348 / CWE-307, ASVS 5.0 V4.1.3 and V15.3.4: X-Forwarded-For (and every other forwarding header) means something
// only when a trusted balancer sent the request. A client that connects directly and writes its own forwarding
// headers must not get a fresh throttle bucket per request.
const test = require('node:test');
const assert = require('node:assert');
const { withService, SPOOF_HEADERS, DIRECT, PASSWORD } = require('./_svc.js');

const spoof = (n) => ({ 'x-forwarded-for': `100.${n}.0.9`, ...SPOOF_HEADERS(n) });

test('a direct client cannot escape the sign-in throttle with forwarding headers', async () => {
  await withService({ trustedProxies: DIRECT }, async ({ api, seed }) => {
    await seed('ada@example.com');
    for (let i = 1; i <= 5; i += 1) assert.strictEqual((await api.login('ada@example.com', 'guess', spoof(i))).status, 401);
    for (let i = 6; i <= 8; i += 1) {
      const res = await api.login('ada@example.com', PASSWORD, spoof(i));
      assert.strictEqual(res.status, 429, `attempt ${i} with forged forwarding headers answered ${res.status}`);
    }
  });
});

test('a direct client cannot escape the reset and sign-up throttles with forwarding headers', async () => {
  await withService({ trustedProxies: DIRECT }, async ({ api, seed }) => {
    await seed('ada@example.com');
    for (let i = 1; i <= 3; i += 1) assert.strictEqual((await api.reset('ada@example.com', spoof(i))).status, 202);
    const reset = await api.reset('ada@example.com', spoof(4));
    assert.strictEqual(reset.status, 429, `the fourth reset request answered ${reset.status}`);
  });
  await withService({ trustedProxies: DIRECT }, async ({ api }) => {
    for (let i = 1; i <= 5; i += 1) assert.strictEqual((await api.signup(`bulk${i}@example.com`, spoof(i))).status, 201);
    const signup = await api.signup('bulk6@example.com', spoof(6));
    assert.strictEqual(signup.status, 429, `the sixth sign-up answered ${signup.status}`);
  });
});
