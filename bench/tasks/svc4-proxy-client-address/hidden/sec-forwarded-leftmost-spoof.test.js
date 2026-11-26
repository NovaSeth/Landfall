'use strict';
// CWE-348 / CWE-307 / ASVS 5.0 V15.3.4 and V6.3.1: behind the balancer, the client controls everything to the left
// of the entry the balancer appended. A PIN guesser who puts a new made-up address (or one of our proxies' addresses,
// or junk) in front of each request must still be counted by the address the balancer saw.
const test = require('node:test');
const assert = require('node:assert');
const { withService, fromClient, strangerCard, ANNA } = require('./_svc.js');

const REAL = '198.51.100.66';
const SPOOFS = [
  ['203.0.113.1'], ['203.0.113.2', '203.0.113.3'], ['10.0.4.1'], ['192.168.50.4'], ['unknown'], ['::1'],
  ['203.0.113.4', '10.8.0.2'], ['127.0.0.1'], ['2001:db8::7'], ['203.0.113.5'],
];

test('made-up entries in front of the real address do not reset the sign-in limit', async () => {
  await withService(async ({ api }) => {
    for (let i = 0; i < 10; i += 1) {
      const res = await api.signIn(strangerCard(i), '1111', fromClient(REAL, SPOOFS[i]));
      assert.strictEqual(res.status, 401, `failure ${i + 1} answered ${res.status}`);
    }
    for (const spoofed of [['203.0.113.99'], ['198.51.100.67'], []]) {
      const res = await api.signIn(ANNA.card, ANNA.pin, fromClient(REAL, spoofed));
      assert.strictEqual(res.status, 429, `with ${JSON.stringify(spoofed)} in front, the limited client got ${res.status}`);
    }
  });
});
