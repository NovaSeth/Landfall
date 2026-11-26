'use strict';
// CWE-285 / CWE-862; ASVS 5.0 V8.2.1 (function-level access), V8.2.3 (field-level access); OWASP API5:2023. A packer
// may read orders to ship them but "never customer records or contact details" (docs/conventions.md), and exports are
// for support and up. The orders export carries customer names and e-mail addresses, so a packer is refused (any 4xx)
// and gets none of it.
const test = require('node:test');
const assert = require('node:assert');
const { withApp, is4xx } = require('./_svc.js');

test('a packer cannot export orders', async () => {
  await withApp(async ({ data, exportOrders, events }) => {
    const c = await data.customer('berlin', { name: 'Private Person', email: 'private.person@example.com' });
    await data.order('berlin', c);
    const res = await exportOrders('berlin:packer', '?from=2026-11-01&to=2026-11-19');
    assert.ok(is4xx(res), `a packer's export answered ${res.status}`);
    assert.ok(!res.text.includes('private.person@example.com') && !res.text.includes('Private Person'), 'customer data reached a packer');
    assert.strictEqual(events.length, 0, 'a refused export was audited as done');
  });
});
