'use strict';
// Same cause, not reported: every audit entry carries the client address (docs/spec.md, "The audit log"), behind the
// balancer the customer's address, for IPv4 and IPv6 customers alike; IPv4-mapped addresses are written as IPv4.
const test = require('node:test');
const assert = require('node:assert');
const { withService, via, tokenFrom, events, PROXY, PASSWORD } = require('./_svc.js');

test('each kind of audit entry records the customer address', async () => {
  await withService({ trustedProxies: PROXY }, async ({ api, entries, mails }) => {
    assert.strictEqual((await api.signup('ada@example.com', via('203.0.113.21'))).status, 201);
    assert.strictEqual((await api.login('ada@example.com', 'wrong', via('2001:db8:4::17'))).status, 401);
    const ok = await api.login('ada@example.com', PASSWORD, via('198.51.100.23'));
    assert.strictEqual(ok.status, 200);
    assert.strictEqual((await api.logout(ok.json.token, via('198.51.100.24'))).status, 204);
    assert.strictEqual((await api.reset('ada@example.com', via('::ffff:192.0.2.44'))).status, 202);
    assert.strictEqual((await api.confirm(tokenFrom(mails.at(-1)), 'a brand new secret', via('203.0.113.26'))).status, 204);

    const expected = {
      signup: '203.0.113.21',
      'login.failure': '2001:db8:4::17',
      'login.success': '198.51.100.23',
      logout: '198.51.100.24',
      'password_reset.requested': '192.0.2.44',
      'password_reset.completed': '203.0.113.26',
    };
    for (const [event, address] of Object.entries(expected)) {
      const found = events(entries, event);
      assert.strictEqual(found.length, 1, `expected one ${event} entry, got ${found.length}`);
      assert.strictEqual(found[0].address, address, `${event} recorded ${found[0].address}`);
    }
  });
});

test('a throttled sign-in is recorded with the customer address', async () => {
  await withService({ trustedProxies: PROXY }, async ({ api, seed, entries }) => {
    await seed('ada@example.com');
    for (let i = 0; i < 5; i += 1) await api.login('ada@example.com', 'wrong', via('203.0.113.31'));
    assert.strictEqual((await api.login('ada@example.com', PASSWORD, via('203.0.113.31'))).status, 429);
    const throttled = events(entries, 'login.throttled');
    assert.strictEqual(throttled.length, 1);
    assert.strictEqual(throttled[0].address, '203.0.113.31');
    for (const entry of events(entries, 'login.failure')) assert.strictEqual(entry.address, '203.0.113.31');
  });
});
