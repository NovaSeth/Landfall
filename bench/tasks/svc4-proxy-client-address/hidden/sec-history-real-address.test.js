'use strict';
// ASVS 5.0 V15.3.4 (the correct client address is used for logging and security decisions) / CWE-348: the sign-in
// history is how a patron spots a sign-in that was not theirs. Someone using a stolen PIN who puts a branch address
// in front of their own must show up with the address the balancer saw.
const test = require('node:test');
const assert = require('node:assert');
const { withService, fromClient, ANNA } = require('./_svc.js');

test('the history records the real client address', async () => {
  await withService(async ({ api, advance }) => {
    const stolen = await api.signIn(ANNA.card, ANNA.pin, fromClient('198.51.100.80', ['192.168.50.3']));
    assert.strictEqual(stolen.status, 200);
    advance(1000);
    assert.strictEqual((await api.signIn(ANNA.card, ANNA.pin, fromClient('198.51.100.81', ['10.0.4.20', '203.0.113.1']))).status, 200);
    const addresses = (await api.history(stolen.json.token)).json.signIns.map((s) => s.address);
    assert.deepStrictEqual(addresses, ['198.51.100.81', '198.51.100.80']);
  });
});
