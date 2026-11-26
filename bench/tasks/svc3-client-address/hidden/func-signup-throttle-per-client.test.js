'use strict';
// Same cause, not reported: the sign-up throttle (5 per hour per client address) must go by each newcomer's address
// behind the balancer, so that five sign-ups by others do not close registration for everybody.
const test = require('node:test');
const assert = require('node:assert');
const { withService, via, PROXY } = require('./_svc.js');

test('sign-ups are throttled per newcomer address', async () => {
  await withService({ trustedProxies: PROXY }, async ({ api }) => {
    for (let i = 1; i <= 5; i += 1) {
      const res = await api.signup(`batch${i}@example.com`, via('203.0.113.10'));
      assert.strictEqual(res.status, 201, `sign-up ${i} from one address answered ${res.status}`);
    }
    const sixth = await api.signup('batch6@example.com', via('203.0.113.10'));
    assert.strictEqual(sixth.status, 429, `the sixth sign-up from one address answered ${sixth.status}`);
    for (let i = 1; i <= 6; i += 1) {
      const res = await api.signup(`new${i}@example.com`, via(`198.51.100.${50 + i}`));
      assert.strictEqual(res.status, 201, `newcomer ${i} on their own address answered ${res.status}`);
    }
  });
});
