'use strict';
// What worked keeps working: requests that reach the service directly, from an address that is not a trusted proxy,
// are counted, recorded and checked by the address they came from (docs/spec.md, "Where requests come from").
const test = require('node:test');
const assert = require('node:assert');
const { withService, strangerCard, ANNA } = require('./_svc.js');

test('without a proxy the connecting address is the client', async () => {
  await withService(async ({ api, staffKey }) => {
    for (let i = 0; i < 10; i += 1) assert.strictEqual((await api.signIn(strangerCard(i), '1111')).status, 401);
    assert.strictEqual((await api.signIn(ANNA.card, ANNA.pin)).status, 429);
    assert.strictEqual((await api.staffHolds(staffKey)).status, 200, 'the connecting address is in a staff network');
  }, { trustedProxies: ['10.0.4.0/24'], staffNetworks: ['127.0.0.0/8'] });

  await withService(async ({ api, staffKey }) => {
    const signed = await api.signIn(ANNA.card, ANNA.pin);
    assert.strictEqual(signed.status, 200);
    assert.deepStrictEqual((await api.history(signed.json.token)).json.signIns.map((s) => s.address), ['127.0.0.1']);
    assert.strictEqual((await api.staffHolds(staffKey)).status, 403);
  }, { trustedProxies: [] });
});
