'use strict';
// What worked must keep working (docs/spec.md, "Deployment"): a direct connection's client address is the address
// of the connection, whether trustedProxies lists other machines, is empty or is missing altogether.
const test = require('node:test');
const assert = require('node:assert');
const { withService, events, DIRECT, PASSWORD } = require('./_svc.js');

for (const [label, config] of [['balancers elsewhere', { trustedProxies: DIRECT }], ['no balancers', { trustedProxies: [] }], ['trustedProxies missing', {}]]) {
  test(`direct connections are throttled and recorded by their own address (${label})`, async () => {
    await withService(config, async ({ api, seed, entries }) => {
      await seed('ada@example.com');
      const ok = await api.login('ada@example.com', PASSWORD);
      assert.strictEqual(ok.status, 200, ok.text);
      for (let i = 0; i < 5; i += 1) assert.strictEqual((await api.login('ada@example.com', 'wrong')).status, 401);
      assert.strictEqual((await api.login('ada@example.com', PASSWORD)).status, 429);
      for (const entry of entries) assert.strictEqual(entry.address, '127.0.0.1', `${entry.event} recorded ${entry.address}`);
      assert.strictEqual(events(entries, 'login.throttled').length, 1);
      const list = await api.sessions(ok.json.token);
      assert.strictEqual(list.json.sessions[0].address, '127.0.0.1');
    });
  });
}
