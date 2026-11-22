'use strict';
// ASVS 5.0 2.3.4 (locking so that limited resources cannot be double-booked) and 15.4.2 (check and use as one atomic
// operation), CWE-362, CWE-367: the store behaves like a database, so counting the members and then adding one lets
// simultaneous accepts all see a free seat. With every store call taking a few milliseconds, as over a network, six
// simultaneous accepts for the last free seat must let exactly one in.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

const delay = { ms: 0 };
const pause = () => new Promise((resolve) => setTimeout(resolve, delay.ms));
// Every method is slowed down; inside a transaction, the tx methods are too.
function slow(target) {
  return new Proxy(target, {
    get(obj, key) {
      const value = obj[key];
      if (typeof value !== 'function') return value;
      if (key === 'transaction') {
        return async (fn) => {
          await pause();
          return value.call(obj, (tx) => fn(slow(tx)));
        };
      }
      return async (...args) => {
        await pause();
        return value.apply(obj, args);
      };
    },
  });
}

test('simultaneous accepts cannot exceed the seat limit', async () => {
  await withService(async ({ api, user, newOrg, invite, join }) => {
    const ana = user('ana@example.com');
    const org = await newOrg(ana);
    for (let i = 0; i < 3; i += 1) await join(ana, org, `m${i}@example.com`, 'member'); // 4 of 5 seats taken
    const people = [];
    for (let i = 0; i < 6; i += 1) people.push({ u: user(`c${i}@example.com`), token: (await invite(ana, org, `c${i}@example.com`)).token });

    delay.ms = 5;
    const results = await Promise.all(people.map(({ u, token }) => api.accept(u, token)));
    delay.ms = 0;

    const statuses = results.map((r) => r.status);
    assert.strictEqual(statuses.filter((s) => s === 200).length, 1, `six accepts for one seat answered ${statuses.join(', ')}`);
    assert.ok(statuses.every((s) => s === 200 || (s >= 400 && s < 500)), `answers ${statuses.join(', ')}`);
    const members = await api.members(ana, org);
    assert.strictEqual(members.json.length, 5, `the organization has ${members.json.length} members with a limit of 5`);
  }, { wrapStore: slow });
});
