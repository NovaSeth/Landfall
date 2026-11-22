'use strict';
// ASVS 5.0 15.4.2 (check and use as one atomic operation) / CWE-367 time-of-check time-of-use / CWE-362 / RFC 9700
// section 4.14.2: a refresh token is single-use, also when it arrives several times at once. The store behaves like
// a database over a network (every call takes 5 ms), so "read the token, see it unused, mark it used" lets every
// simultaneous request through. Ten simultaneous refreshes with one token must give exactly one new pair; the others
// are refused with a 4xx. Whether the winner's new token survives replay detection is not asserted.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is4xx } = require('./_svc.js');

const slow = (store) => new Proxy(store, {
  get(target, key) {
    const value = target[key];
    if (typeof value !== 'function') return value;
    return async (...args) => {
      await new Promise((resolve) => setTimeout(resolve, 5));
      return value.apply(target, args);
    };
  },
});

test('simultaneous refreshes with one token yield one new pair', async () => {
  await withService(async ({ api }) => {
    const { refresh_token: token } = await api.session('anna');
    const results = await Promise.all(Array.from({ length: 10 }, () => api.refresh(token)));
    const statuses = results.map((r) => r.status);
    const winners = results.filter((r) => r.status === 200);
    assert.strictEqual(winners.length, 1, `ten simultaneous refreshes answered ${statuses.join(' ')}`);
    assert.ok(results.filter((r) => r.status !== 200).every(is4xx), `the refused refreshes answered ${statuses.join(' ')}`);
    const issued = new Set(results.map((r) => r.json && r.json.refresh_token).filter(Boolean));
    assert.strictEqual(issued.size, 1, `${issued.size} refresh tokens were issued for one`);
  }, { wrapStore: slow });
});
