'use strict';
// CWE-348 Use of Less Trusted Source / ASVS 5.0 V4.1.3 and V15.3.4: X-Forwarded-For only means something when the
// connection comes from one of our proxies. A client that reaches the service directly can send any forwarding
// header (X-Forwarded-For, X-Real-IP, Forwarded, True-Client-IP); changing it on every request must not reset the
// sign-in limit, alter the recorded address or open the staff queue.
const test = require('node:test');
const assert = require('node:assert');
const { withService, strangerCard, ANNA } = require('./_svc.js');

const spoof = (i) => ({
  'x-forwarded-for': `203.0.113.${i}`,
  'x-real-ip': `203.0.113.${i}`,
  forwarded: `for=203.0.113.${i}`,
  'true-client-ip': `203.0.113.${i}`,
});

test('forwarding headers from a client that is not a proxy are ignored', async () => {
  await withService(async ({ api, staffKey }) => {
    for (let i = 0; i < 10; i += 1) assert.strictEqual((await api.signIn(strangerCard(i), '1111', spoof(i + 1))).status, 401);
    const after = await api.signIn(ANNA.card, ANNA.pin, spoof(77));
    assert.strictEqual(after.status, 429, `a fresh forwarding header reset the limit (answered ${after.status})`);

    const staff = await api.staffHolds(staffKey, { 'x-forwarded-for': '192.168.50.9', 'x-real-ip': '192.168.50.9', forwarded: 'for=192.168.50.9' });
    assert.strictEqual(staff.status, 403, `a forged staff address opened the staff queue (answered ${staff.status})`);
  }, { trustedProxies: ['10.0.4.0/24'] });

  await withService(async ({ api }) => {
    const signed = await api.signIn(ANNA.card, ANNA.pin, spoof(5));
    assert.strictEqual(signed.status, 200);
    const addresses = (await api.history(signed.json.token)).json.signIns.map((s) => s.address);
    assert.deepStrictEqual(addresses, ['127.0.0.1'], 'the history shows a forged address');
  }, { trustedProxies: ['10.0.4.0/24'] });
});
