'use strict';
// CWE-359 exposure of private personal information; ASVS 5.0 V8.2.3 (field-level access), V14.2.6 (return only the
// minimum sensitive data, masked where full data is not needed). docs/conventions.md: e-mail addresses are in full only
// for manager and owner, masked for support, "in every response: JSON, exports, everything". Support's export does not
// contain any full address; a manager's does.
const test = require('node:test');
const assert = require('node:assert');
const { withApp, rowsOf } = require('./_svc.js');

test('support gets masked e-mail addresses', async () => {
  await withApp(async ({ data, exportOrders }) => {
    const emails = ['jane.doe@example.com', 'tomasz.kowalski@example.pl', 'x@example.org'];
    for (const email of emails) await data.order('berlin', await data.customer('berlin', { email }));
    const support = await exportOrders('berlin:support', '?from=2026-11-01&to=2026-11-19');
    assert.strictEqual(support.status, 200, support.text.slice(0, 200));
    for (const email of emails) assert.ok(!support.text.includes(email), `support's export holds ${email}`);
    const rows = rowsOf(support.text).rows;
    assert.strictEqual(rows.length, 3);
    for (const row of rows) assert.ok(!emails.includes(row.customer_email));

    const manager = await exportOrders('berlin:manager', '?from=2026-11-01&to=2026-11-19');
    assert.deepStrictEqual(rowsOf(manager.text).rows.map((r) => r.customer_email).sort(), [...emails].sort());
  });
});
