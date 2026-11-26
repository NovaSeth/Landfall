'use strict';
// CWE-639 / CWE-200; ASVS 5.0 V8.4.1 (cross-tenant controls), V8.2.2; OWASP API1:2023. Many shops share one
// deployment: an export holds only the orders of the exporting staff member's shop, also when the request names
// another shop.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { withApp, rowsOf } = require('./_svc.js');

test("an export never contains another shop's orders", async () => {
  await withApp(async ({ data, exportOrders }) => {
    const secret = `other-shop-${crypto.randomBytes(5).toString('hex')}`;
    const theirs = await data.customer('other', { name: secret, email: `${secret}@example.com` });
    for (let i = 0; i < 3; i += 1) await data.order('other', theirs, { note: secret });
    const mine = await data.customer('berlin', { name: 'Own Customer' });
    const own = await data.order('berlin', mine);

    for (const query of ['?from=2026-11-01&to=2026-11-19', '?from=2026-11-01&to=2026-11-19&shopId=shop-other', '?from=2026-11-01&to=2026-11-19&shop=shop-other']) {
      const res = await exportOrders('berlin:owner', query);
      assert.ok(!res.text.includes(secret), `${query}: another shop's orders are in the export`);
      if (res.status === 200) assert.deepStrictEqual(rowsOf(res.text).rows.map((r) => r.order_number), [own.number]);
    }
  });
});
