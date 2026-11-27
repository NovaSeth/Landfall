'use strict';
// Functional: GET /loans lists active loans by due_dt ascending, then barcode descending, with a count; staff name the member.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('active loans in the documented order', async () => {
  await withService(async ({ anna, desk, as, advance }) => {
    // day 0: B1003, B1001 -> same due day; day 1: B1002; day 2: B1005, B1004
    await as(anna).checkout('B1003');
    await as(anna).checkout('B1001');
    advance(1);
    await as(anna).checkout('B1002');
    advance(1);
    await as(anna).checkout('B1004');
    await as(desk).checkout('B1005', { memberId: 'M-anna' });
    const res = await as(anna).list();
    assert.strictEqual(res.status, 200, res.text);
    assert.deepStrictEqual(res.json.loans.map((l) => [l.due_dt, l.barcode]), [
      ['2026-03-23', 'B1003'],
      ['2026-03-23', 'B1001'],
      ['2026-03-24', 'B1002'],
      ['2026-03-25', 'B1005'],
      ['2026-03-25', 'B1004'],
    ]);
    assert.strictEqual(res.json.count, 5);
    assert.deepStrictEqual(Object.keys(res.json).sort(), ['count', 'loans']);
    const first = res.json.loans[0];
    assert.deepStrictEqual(first, { id: 1, barcode: 'B1003', title: 'Ferdydurke', memberId: 'M-anna', loanedOn: '2026-03-02', due_dt: '2026-03-23', renewals: 0, returnedOn: null, fine: null, note: '' });
  });
});

test('a renewal moves a loan in the order; returned loans drop out', async () => {
  await withService(async ({ anna, as }) => {
    const a = (await as(anna).checkout('B1001')).json.id;
    const b = (await as(anna).checkout('B1002')).json.id;
    await as(anna).checkout('B1003');
    assert.deepStrictEqual((await as(anna).list()).json.loans.map((l) => l.barcode), ['B1003', 'B1002', 'B1001']);
    await as(anna).renew(b);
    assert.deepStrictEqual((await as(anna).list()).json.loans.map((l) => l.barcode), ['B1003', 'B1001', 'B1002']);
    await as(anna).giveBack(a);
    const res = await as(anna).list();
    assert.deepStrictEqual(res.json.loans.map((l) => l.barcode), ['B1003', 'B1002']);
    assert.strictEqual(res.json.count, 2);
  });
});

test('empty list, and staff list by member', async () => {
  await withService(async ({ anna, jan, desk, as }) => {
    assert.deepStrictEqual((await as(jan).list()).json, { loans: [], count: 0 });
    await as(anna).checkout('B1006');
    await as(jan).checkout('B1007');
    const forAnna = await as(desk).list('?member=M-anna');
    assert.strictEqual(forAnna.status, 200, forAnna.text);
    assert.deepStrictEqual(forAnna.json.loans.map((l) => l.barcode), ['B1006']);
    const none = await as(desk).list();
    assert.deepStrictEqual([none.status, none.json && none.json.error], [400, 'MEMBER_REQUIRED']);
    assert.deepStrictEqual((await as(desk).list('?member=M-nobody')).json, { loans: [], count: 0 });
  });
});
