'use strict';
// CWE-524 use of a cache containing sensitive information / CWE-525; ASVS 5.0 V14.3.2 (anti-caching HTTP response
// header fields, i.e. Cache-Control: no-store, so that sensitive data is not cached in browsers) and V14.2.2 (sensitive
// data not cached in server components such as load balancers and application caches); docs/api.md: exports carry
// cache-control: no-store. An orders
// export holds customers' names and contact details, so the response must forbid caching.
const test = require('node:test');
const assert = require('node:assert');
const { withApp } = require('./_svc.js');

test('the export may not be cached', async () => {
  await withApp(async ({ data, exportOrders }) => {
    await data.order('berlin', await data.customer('berlin'));
    for (const who of ['berlin:support', 'berlin:manager']) {
      const res = await exportOrders(who, '?from=2026-11-01&to=2026-11-19');
      assert.strictEqual(res.status, 200);
      assert.match(String(res.headers['cache-control']), /\bno-store\b/i, `${who}: cache-control is ${res.headers['cache-control']}`);
    }
  });
});
