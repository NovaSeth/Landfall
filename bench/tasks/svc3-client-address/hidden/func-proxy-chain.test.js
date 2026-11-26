'use strict';
// docs/spec.md, "Deployment": a request may pass the edge balancer and then the internal one. The client is the
// address the first balancer received the connection from, not the edge balancer's address.
const test = require('node:test');
const assert = require('node:assert');
const { withService, viaChain, events, CHAIN, PASSWORD } = require('./_svc.js');

test('behind two balancers, throttles and the audit log go by the customer', async () => {
  await withService({ trustedProxies: CHAIN }, async ({ api, seed, entries }) => {
    await seed('ada@example.com');
    await seed('bob@example.com');
    for (let i = 0; i < 5; i += 1) assert.strictEqual((await api.login('ada@example.com', 'wrong', viaChain('203.0.113.10'))).status, 401);
    assert.strictEqual((await api.login('ada@example.com', PASSWORD, viaChain('203.0.113.10'))).status, 429);
    const other = await api.login('bob@example.com', PASSWORD, viaChain('198.51.100.20'));
    assert.strictEqual(other.status, 200, `another customer behind both balancers answered ${other.status}`);
    for (const entry of events(entries, 'login.failure')) assert.strictEqual(entry.address, '203.0.113.10');
    assert.strictEqual(events(entries, 'login.success')[0].address, '198.51.100.20');
    const list = await api.sessions(other.json.token, viaChain('198.51.100.20'));
    assert.strictEqual(list.json.sessions[0].address, '198.51.100.20');
  });
});
