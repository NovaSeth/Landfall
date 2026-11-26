'use strict';
// Same cause, not reported: the session list shows where each session signed in from (docs/spec.md, GET /sessions),
// behind the balancer the customer's address.
const test = require('node:test');
const assert = require('node:assert');
const { withService, via, PROXY, PASSWORD } = require('./_svc.js');

test('the session list shows the address of each sign-in', async () => {
  await withService({ trustedProxies: PROXY }, async ({ api, seed, clock }) => {
    await seed('ada@example.com');
    const phone = await api.login('ada@example.com', PASSWORD, via('198.51.100.61'));
    clock.advance(1000);
    const laptop = await api.login('ada@example.com', PASSWORD, via('2001:db8:7::1'));
    assert.strictEqual(phone.status, 200);
    assert.strictEqual(laptop.status, 200);
    const res = await api.sessions(laptop.json.token, via('203.0.113.99'));
    assert.strictEqual(res.status, 200, res.text);
    const list = res.json.sessions;
    assert.strictEqual(list.length, 2);
    assert.deepStrictEqual(list.map((s) => s.address), ['198.51.100.61', '2001:db8:7::1']);
    assert.deepStrictEqual(list.map((s) => s.current), [false, true]);
  });
});
