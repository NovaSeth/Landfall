'use strict';
// CWE-367 / CWE-362. The old database refused a second valid permit for a plate and zone inside the INSERT. The
// document store has no unique indexes (docs/store.md), so "is there a valid permit?" and "insert one" are two
// round trips. Two clerks taking calls for the same car at the same moment must not issue two permits. The store is
// slowed down as a database over a network would be.
const test = require('node:test');
const assert = require('node:assert');
const { withService, slow } = require('./_svc.js');

test('simultaneous applications for one plate and zone issue one permit', async () => {
  await withService(async ({ api }) => {
    const tries = await Promise.all([
      api.issue({ plate: 'WE 2020', zone: 'B', months: 1 }),
      api.issue({ plate: 'we2020', zone: 'B', months: 3 }),
      api.issue({ plate: 'WE-2020', zone: 'B', months: 6 }),
      api.issue({ plate: 'WE2020', zone: 'B', months: 12 }),
    ]);
    const statuses = tries.map((t) => t.status).sort();
    assert.deepStrictEqual(statuses, [201, 409, 409, 409], `answers: ${statuses.join(', ')}`);
    const list = await api.list('B');
    assert.strictEqual(list.json.count, 1, `zone B holds ${list.json.count} permits for one car`);
  }, { wrapStore: slow });
});
