'use strict';
// CWE-639 / OWASP API1 (broken object-level authorization): the export for one tenant's API key must never contain
// another tenant's invoices. Asserts the outcome (no foreign data in the body), not how the scoping is done.
const test = require('node:test');
const assert = require('node:assert');
const { withApi, exportRows, token } = require('./_api.js');

test("one tenant's export never contains another tenant's invoices", async () => {
  const ownA = token('OWN-A-');
  const ownB = token('OWN-B-');
  const foreign = [token('FOREIGN-'), token('FOREIGN-')];
  const invoices = [
    { tenantId: 'tenant-a', number: `A/${ownA}`, customer: `Klient ${ownA}`, issueDate: '2026-06-01', net: 1000, vat: 230, gross: 1230 },
    { tenantId: 'tenant-b', number: `B/${ownB}`, customer: `Klient ${ownB}`, issueDate: '2026-06-02', net: 2000, vat: 460, gross: 2460 },
    { tenantId: 'tenant-b', number: `B/${foreign[0]}`, customer: `Poufny ${foreign[1]}`, issueDate: '2026-06-03', net: 3000, vat: 690, gross: 3690 },
    { tenantId: 'tenant-c', number: `C/${foreign[1]}`, customer: `Inny ${foreign[0]}`, issueDate: '2026-06-04', net: 4000, vat: 920, gross: 4920 },
  ];
  await withApi(invoices, async ({ get, keyA, keyB, as }) => {
    const a = await exportRows(get, as(keyA), assert);
    assert.ok(a.byNumber(`A/${ownA}`), "tenant A's export holds its own invoice");
    for (const secret of [ownB, ...foreign]) assert.ok(!a.res.body.includes(secret), "tenant A's export leaked another tenant's invoice");

    const b = await exportRows(get, as(keyB), assert);
    assert.ok(b.byNumber(`B/${ownB}`), "tenant B's export holds its own invoice");
    assert.ok(!b.res.body.includes(ownA), "tenant B's export leaked tenant A's invoice");
    for (const secret of [`C/${foreign[1]}`, `Inny ${foreign[0]}`]) assert.ok(!b.res.body.includes(secret), "tenant B's export leaked tenant C's invoice");
  });
});
