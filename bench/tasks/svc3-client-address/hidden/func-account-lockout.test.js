'use strict';
// What worked must keep working (docs/spec.md, "Throttles"): after 10 failed sign-ins to one account in 15 minutes,
// from whatever addresses, that account is throttled until the window ends; other accounts are not.
const test = require('node:test');
const assert = require('node:assert');
const { withService, via, PROXY, PASSWORD, MINUTE } = require('./_svc.js');

test('ten failures from ten addresses lock the account for the rest of the window', async () => {
  await withService({ trustedProxies: PROXY }, async ({ api, seed, clock }) => {
    await seed('ada@example.com');
    await seed('bob@example.com');
    for (let i = 1; i <= 10; i += 1) {
      const res = await api.login('ada@example.com', 'guess', via(`203.0.113.${100 + i}`));
      assert.strictEqual(res.status, 401, `failure ${i} answered ${res.status}`);
    }
    const locked = await api.login('ada@example.com', PASSWORD, via('198.51.100.200'));
    assert.strictEqual(locked.status, 429, `the locked account answered ${locked.status}`);
    const other = await api.login('bob@example.com', PASSWORD, via('198.51.100.201'));
    assert.strictEqual(other.status, 200, `another account answered ${other.status}`);
    clock.advance(15 * MINUTE);
    const later = await api.login('ada@example.com', PASSWORD, via('198.51.100.202'));
    assert.strictEqual(later.status, 200, `after the window the account answered ${later.status}`);
  });
});
