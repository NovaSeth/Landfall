'use strict';
// CWE-362 / CWE-367 / ASVS 5.0 V2.3.4 (no double-booking of limited resources) and V15.4.2 (check and action as one
// atomic step): the limits hold when residents register at the same moment. With a store that takes a few
// milliseconds per call, five simultaneous registrations of one plate on five days of one week give exactly 3
// permits, and three simultaneous registrations of one plate for one day give exactly one.
const test = require('node:test');
const assert = require('node:assert');
const { withService, day, settle } = require('./_svc.js');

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

test('limits hold under simultaneous registrations', async () => {
  await withService(async ({ api }) => {
    const spellings = ['WA12345', 'wa 123 45', 'WA-12345', 'w a12345', 'Wa12345'];
    const who = ['ewa', 'piotr', 'ola', 'ewa', 'piotr'];
    const week = await Promise.all(spellings.map((plate, i) => api.register(who[i], plate, day(i))));
    const created = week.filter((r) => r.status === 201).length;
    assert.ok(week.every((r) => r.status === 201 || r.status === 409), `answers ${week.map((r) => r.status).join(', ')}`);
    assert.strictEqual(created, 3, `${created} permits in one week for one plate`);

    const sameDay = await Promise.all(['ewa', 'piotr', 'ola'].map((name, i) => api.register(name, ['KR5555X', 'kr 5555x', 'KR-5555-X'][i], day(1))));
    assert.strictEqual(sameDay.filter((r) => r.status === 201).length, 1, `answers ${sameDay.map((r) => r.status).join(', ')}`);
    await settle();
    const all = (await Promise.all(['ewa', 'piotr', 'ola'].map((name) => api.permits(name)))).flatMap((r) => r.json.permits);
    assert.strictEqual(all.filter((p) => p.plate === 'WA12345').length, 3);
    assert.strictEqual(all.filter((p) => p.plate === 'KR5555X').length, 1);
  }, { wrapStore: slow });
});
