'use strict';
// CWE-362 lost update. Renewal reads the loan, then writes due_dt and renewals. Run several times at once on the
// asynchronous store, a read-modify-write lets every request pass the two-renewal limit and lose the extensions.
// Four simultaneous renewals of a fresh loan must give exactly two renewals of 14 days each.
const test = require('node:test');
const assert = require('node:assert');
const { withService, slow } = require('./_svc.js');

test('simultaneous renewals respect the limit and are all counted', async () => {
  await withService(async ({ anna, as }) => {
    const id = (await as(anna).checkout('B1001')).json.id; // due 2026-03-23
    const tries = await Promise.all([as(anna).renew(id), as(anna).renew(id), as(anna).renew(id), as(anna).renew(id)]);
    const statuses = tries.map((t) => t.status).sort();
    assert.deepStrictEqual(statuses, [200, 200, 422, 422], `answers: ${statuses.join(', ')}`);
    const loan = (await as(anna).get(id)).json;
    assert.strictEqual(loan.renewals, 2);
    assert.strictEqual(loan.due_dt, '2026-04-20');
  }, { wrapStore: slow });
});
