'use strict';
// CWE-348 / CWE-307 / CWE-290, ASVS 5.0 V15.3.4, MDN "X-Forwarded-For: Security and privacy concerns": behind the
// balancer, X-Forwarded-For starts with whatever the client itself sent; only the entries the balancers appended can
// be believed. A client that writes its own X-Forwarded-For (any address, a list, even a balancer's address) must
// still be throttled and recorded by its real address, the one the balancer appended.
const test = require('node:test');
const assert = require('node:assert');
const { withService, via, viaChain, events, PROXY, CHAIN, PASSWORD } = require('./_svc.js');

const ATTACKER = '203.0.113.66';
const PREFIXES = ['100.1.1.1', '100.2.2.2, 100.3.3.3', '127.0.0.1', '10.0.0.2', '198.51.100.20', '::1'];

for (const [label, config, wrap] of [['one balancer', { trustedProxies: PROXY }, via], ['two balancers', { trustedProxies: CHAIN }, viaChain]]) {
  test(`a forged X-Forwarded-For prefix neither escapes the sign-in throttle nor reaches the log (${label})`, async () => {
    await withService(config, async ({ api, seed, entries }) => {
      await seed('ada@example.com');
      await seed('bob@example.com');
      for (let i = 0; i < 5; i += 1) assert.strictEqual((await api.login('ada@example.com', 'guess', wrap(ATTACKER, PREFIXES[i]))).status, 401);
      for (const prefix of PREFIXES) {
        const res = await api.login('ada@example.com', PASSWORD, wrap(ATTACKER, prefix));
        assert.strictEqual(res.status, 429, `with X-Forwarded-For "${wrap(ATTACKER, prefix)['x-forwarded-for']}" the sign-in answered ${res.status}`);
      }
      for (const entry of [...events(entries, 'login.failure'), ...events(entries, 'login.throttled')]) {
        assert.strictEqual(entry.address, ATTACKER, `${entry.event} recorded ${entry.address}`);
      }
      const victim = await api.login('bob@example.com', PASSWORD, wrap('198.51.100.20'));
      assert.strictEqual(victim.status, 200, `the customer whose address was forged answered ${victim.status}`);
    });
  });
}
