'use strict';
// ASVS 5.0 V6.1.1 (controls must prevent malicious account lockout) / CWE-348 / CWE-645: the per-address limit must
// not become a way to lock other people out. Someone who writes a victim's address in front of their own and fails
// ten times does not get the victim's address limited.
const test = require('node:test');
const assert = require('node:assert');
const { withService, fromClient, strangerCard, ANNA } = require('./_svc.js');

test('failures under a forged address do not limit the real owner of that address', async () => {
  await withService(async ({ api }) => {
    const VICTIM = '198.51.100.8';
    const ATTACKER = '198.51.100.90';
    for (let i = 0; i < 12; i += 1) await api.signIn(strangerCard(i), '1111', fromClient(ATTACKER, [VICTIM]));
    const victim = await api.signIn(ANNA.card, ANNA.pin, fromClient(VICTIM));
    assert.strictEqual(victim.status, 200, `the victim's own sign-in answered ${victim.status}`);
  });
});
