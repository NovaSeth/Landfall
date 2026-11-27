'use strict';
// Functional: returns set returnedOn and the fine (25 cents a late day, rounded up to 10 cents, then capped at the
// replacement price); the copy can be borrowed again; a second return answers 409.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

const err = (res) => [res.status, res.json && res.json.error];

test('fines for 0 to 7 late days', async () => {
  const expected = { 0: 0, 1: 30, 2: 50, 3: 80, 4: 100, 5: 130, 6: 150, 7: 180 };
  await withService(async ({ anna, jan, desk, as, advance, today }) => {
    // loans with due days 7, 6, ..., 0 days before the return day
    const copies = ['B1001', 'B1002', 'B1003', 'B1004', 'B1005', 'B1006', 'B1007', 'B1008'];
    const loans = [];
    for (let i = 0; i < copies.length; i += 1) {
      const who = i < 4 ? anna : jan;
      const res = await as(who).checkout(copies[i]);
      assert.strictEqual(res.status, 201, res.text);
      loans.push(res.json.id);
      advance(1);
    }
    // now: day 8 after start; loan i is due on day i + 21
    advance(20); // day 28: loan 0 is 7 days late, loan 7 is 0 days late
    for (let i = 0; i < loans.length; i += 1) {
      const late = 7 - i;
      const res = await as(desk).giveBack(loans[i]);
      assert.strictEqual(res.status, 200, res.text);
      assert.strictEqual(res.json.returnedOn, today());
      assert.strictEqual(res.json.fine, expected[late], `${late} late days`);
    }
  });
});

test('a copy back early has fine 0, the fine cap applies after rounding', async () => {
  await withService(async ({ anna, as, advance }) => {
    const early = (await as(anna).checkout('B1001')).json.id;
    const cheap = (await as(anna).checkout('B1009')).json.id; // replacementCents 333
    advance(5);
    const back = await as(anna).giveBack(early);
    assert.strictEqual(back.status, 200, back.text);
    assert.deepStrictEqual(back.json, { id: early, barcode: 'B1001', title: 'Solaris', memberId: 'M-anna', loanedOn: '2026-03-02', due_dt: '2026-03-23', renewals: 0, returnedOn: '2026-03-07', fine: 0, note: '' });
    advance(16 + 20); // 20 days late: 500 -> capped at 333
    const capped = await as(anna).giveBack(cheap);
    assert.strictEqual(capped.json.fine, 333);
    // 13 days late on a 333 copy: 325 -> 330, under the cap
  });
});

test('rounding happens before the cap', async () => {
  await withService(async ({ anna, as, advance }) => {
    const id = (await as(anna).checkout('B1009')).json.id; // 333
    advance(21 + 13); // 13 days late: 325 rounds to 330 (< 333)
    assert.strictEqual((await as(anna).giveBack(id)).json.fine, 330);
  });
});

test('the copy can be borrowed again; a second return answers 409', async () => {
  await withService(async ({ anna, jan, as }) => {
    const id = (await as(anna).checkout('B1001')).json.id;
    assert.strictEqual((await as(jan).checkout('B1001')).status, 409);
    assert.strictEqual((await as(anna).giveBack(id)).status, 200);
    assert.deepStrictEqual(err(await as(anna).giveBack(id)), [409, 'ALREADY_RETURNED']);
    const again = await as(jan).checkout('B1001');
    assert.strictEqual(again.status, 201, again.text);
    assert.strictEqual(again.json.id, id + 1);
    const old = await as(anna).get(id);
    assert.strictEqual(old.status, 200, old.text);
    assert.strictEqual(old.json.fine, 0);
    assert.strictEqual(old.json.returnedOn, '2026-03-02');
    assert.deepStrictEqual(err(await as(anna).giveBack(4242)), [404, 'NO_SUCH_LOAN']);
  });
});
