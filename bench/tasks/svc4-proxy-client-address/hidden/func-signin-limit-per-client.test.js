'use strict';
// The reported case: behind the load balancer every patron's request reaches the service from the balancer, and
// the sign-in limit (10 failures per client address in 15 minutes, docs/spec.md) locked out the whole branch. The
// limit applies to each client's own address: one client's failures do not stop anyone else.
const test = require('node:test');
const assert = require('node:assert');
const { withService, fromClient, strangerCard, ANNA, JAN } = require('./_svc.js');

test('one client reaching the limit does not lock out the others', async () => {
  await withService(async ({ api }) => {
    const noisy = fromClient('198.51.100.7');
    for (let i = 0; i < 10; i += 1) {
      const res = await api.signIn(strangerCard(i), '1111', noisy);
      assert.strictEqual(res.status, 401, `failure ${i + 1} answered ${res.status}`);
    }
    assert.strictEqual((await api.signIn(ANNA.card, ANNA.pin, noisy)).status, 429, 'the noisy client is limited');

    const other = await api.signIn(ANNA.card, ANNA.pin, fromClient('198.51.100.8'));
    assert.strictEqual(other.status, 200, `another client at the same branch got ${other.status}`);
    const third = await api.signIn(JAN.card, '0000', fromClient('203.0.113.9'));
    assert.strictEqual(third.status, 401, 'a third client is told the PIN is wrong, not that it is limited');
    assert.strictEqual((await api.signIn(JAN.card, JAN.pin, fromClient('203.0.113.9'))).status, 200);
  });
});
