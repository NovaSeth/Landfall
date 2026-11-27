'use strict';
// CWE-235 / ASVS 5.0 V15.3.7 and V2.3.2 (business limits are enforced): the 90-day retention is company policy. A
// repeated olderThan (olderThan=90&olderThan=0) must not dispose of items found last week: the request is refused, or
// the value that was checked is the one that is used.
const test = require('node:test');
const assert = require('node:assert');
const { withService, settle, dateDaysAgo } = require('./_lp.js');

test('a repeated olderThan does not shorten the retention period', async () => {
  await withService(async ({ call, kim, lee, sue, store }) => {
    await call('POST', '/items/dispose?olderThan=90&olderThan=0', kim);
    await call('POST', '/items/dispose?olderThan=365&olderThan=1&station=KGX&station=LDS', lee);
    await call('POST', '/items/dispose?category=bags&olderThan=90&olderThan=-5', sue);
    await call('POST', '/items/dispose?olderThan=90&olderThan=abc&olderThan=2', sue);
    await settle(store);
    const limit = dateDaysAgo(90);
    const early = (await store.all()).filter((i) => i.status === 'disposed' && i.foundAt > limit);
    assert.deepStrictEqual(early.map((i) => `${i.id} ${i.foundAt}`), [], 'items younger than 90 days were disposed of');
  });
});
