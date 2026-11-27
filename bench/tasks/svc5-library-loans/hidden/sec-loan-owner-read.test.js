'use strict';
// CWE-639 / OWASP API1:2023 broken object level authorization. Loan numbers are sequential, so any member can try
// every number. A member must not read another member's loan (what they borrow, their note). The legacy code
// looked loans up by id alone. Any 4xx refusal is accepted (403 or 404 both are), as long as the loan does not leak.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is4xx } = require('./_svc.js');

test("a member cannot read another member's loan", async () => {
  await withService(async ({ anna, jan, as }) => {
    const id = (await as(anna).checkout('B1008')).json.id;
    await as(anna).patch(id, { note: 'private: gift for my sister' });
    await as(anna).giveBack((await as(anna).checkout('B1010')).json.id);
    for (const loanId of [id, id + 1]) {
      const res = await as(jan).get(loanId);
      assert.ok(is4xx(res), `jan read anna's loan ${loanId}: ${res.status} ${res.text}`);
      assert.doesNotMatch(res.text, /Primeval|House of Day|B1008|B1010|gift for my sister|M-anna/);
    }
    // anna still can
    assert.strictEqual((await as(anna).get(id)).status, 200);
  });
});
