'use strict';
// CWE-235 / CWE-639 / ASVS 5.0 V15.3.7 and V8.2.2: disposal is a write. Kim (KGX only) sending
// station=KGX&station=YRK must not dispose of York's items.
const test = require('node:test');
const assert = require('node:assert');
const { withService, settle } = require('./_lp.js');

test('a repeated station does not let staff dispose of other stations', async () => {
  await withService(async ({ call, kim, lee, store, truth }) => {
    await call('POST', '/items/dispose?olderThan=90&station=KGX&station=YRK', kim);
    await call('POST', '/items/dispose?olderThan=90&station=KGX&station=KGX&station=YRK&category=bags&category=umbrellas', kim);
    await call('POST', '/items/dispose?station=LDS&station=YRK&olderThan=120', lee);
    await settle(store);
    for (const item of truth.items.filter((i) => i.station === 'YRK')) {
      assert.strictEqual((await store.get(item.id)).status, item.status, `${item.description} was changed`);
    }
  });
});
