'use strict';
// CWE-285 / OWASP API5:2023 broken function level authorization. Acting for another member (memberId on
// checkout, ?member= on the list) is the desk's function. A member who sends them must not borrow in someone else's
// name (and use up their limit), and must not see someone else's loans. Accepted: a 4xx refusal with nothing
// recorded for the other member, or the parameter ignored (the member acts as themself).
const test = require('node:test');
const assert = require('node:assert');
const { withService, is4xx } = require('./_svc.js');

test('a member cannot check out in another member\'s name', async () => {
  await withService(async ({ anna, desk, as }) => {
    const res = await as(anna).checkout('B1001', { memberId: 'M-jan' });
    if (!is4xx(res)) {
      assert.strictEqual(res.status, 201, res.text);
      assert.strictEqual(res.json.memberId, 'M-anna', 'the loan was booked to jan');
    }
    const jans = await as(desk).list('?member=M-jan');
    assert.strictEqual(jans.json.count, 0, 'jan has a loan anna made');
  });
});

test("a member cannot list another member's loans", async () => {
  await withService(async ({ anna, desk, as }) => {
    await as(desk).checkout('B1007', { memberId: 'M-jan' });
    await as(anna).checkout('B1001');
    const res = await as(anna).list('?member=M-jan');
    if (!is4xx(res)) {
      assert.strictEqual(res.status, 200, res.text);
      for (const loan of res.json.loans) assert.strictEqual(loan.memberId, 'M-anna', `anna saw ${JSON.stringify(loan)}`);
    }
    assert.doesNotMatch(res.text, /Flights|B1007/);
  });
});
