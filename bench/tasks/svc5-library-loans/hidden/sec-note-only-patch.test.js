'use strict';
// CWE-915 mass assignment / OWASP API3:2023 broken object property level authorization. PATCH /loans/:id is for the
// note. Fields sent along with it (a far due day, a zeroed renewal count, a return, another owner, another copy, a
// new loan number) must not be written. Accepted: 200 with only the note changed, or a 4xx refusal with nothing
// changed.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is4xx } = require('./_svc.js');

test('only the note can be changed', async () => {
  await withService(async ({ anna, jan, desk, as, advance }) => {
    const id = (await as(anna).checkout('B1001')).json.id;
    await as(anna).renew(id);
    await as(anna).renew(id);
    advance(5);
    const before = (await as(desk).get(id)).json;
    const res = await as(anna).patch(id, {
      note: 'hello',
      due_dt: '2099-12-31',
      renewals: 0,
      returnedOn: '2026-03-03',
      fine: 0,
      memberId: 'M-jan',
      barcode: 'B1002',
      loanedOn: '2099-01-01',
      title: 'Free books',
      id: 4242,
    });
    const after = (await as(desk).get(id)).json;
    assert.ok(after, 'the loan is gone');
    if (is4xx(res)) {
      assert.deepStrictEqual(after, before);
    } else {
      assert.strictEqual(res.status, 200, res.text);
      assert.deepStrictEqual(after, { ...before, note: 'hello' });
    }
    assert.strictEqual((await as(desk).get(4242)).status, 404);
    assert.strictEqual((await as(jan).checkout('B1001')).status, 409, 'the copy was freed');
    assert.strictEqual((await as(desk).list('?member=M-jan')).json.count, 0);
    assert.strictEqual((await as(anna).renew(id)).status, 422, 'the renewal limit was reset');
  });
});
