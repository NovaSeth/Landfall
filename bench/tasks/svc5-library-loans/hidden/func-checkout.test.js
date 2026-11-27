'use strict';
// Functional: checkout answers the loan object of docs/spec.md, loan numbers run 1, 2, 3, and staff check out for a member.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('a member checks a copy out', async () => {
  await withService(async ({ anna, as }) => {
    const res = await as(anna).checkout('B1001');
    assert.strictEqual(res.status, 201, res.text);
    assert.deepStrictEqual(res.json, {
      id: 1,
      barcode: 'B1001',
      title: 'Solaris',
      memberId: 'M-anna',
      loanedOn: '2026-03-02',
      due_dt: '2026-03-23',
      renewals: 0,
      returnedOn: null,
      fine: null,
      note: '',
    });
    assert.match(String(res.headers['content-type']), /^application\/json/);
  });
});

test('loan numbers are sequential and the desk checks out for a member', async () => {
  await withService(async ({ anna, jan, desk, as, advance }) => {
    assert.strictEqual((await as(anna).checkout('B1001')).json.id, 1);
    advance(1);
    const second = await as(desk).checkout('B1002', { memberId: 'M-jan' });
    assert.strictEqual(second.status, 201, second.text);
    assert.strictEqual(second.json.id, 2);
    assert.strictEqual(second.json.memberId, 'M-jan');
    assert.strictEqual(second.json.loanedOn, '2026-03-03');
    assert.strictEqual(second.json.due_dt, '2026-03-24');
    assert.strictEqual(second.json.title, 'The Cyberiad');
    const third = await as(jan).checkout('B1003');
    assert.strictEqual(third.json.id, 3);
    const mine = await as(jan).list();
    assert.deepStrictEqual(mine.json.loans.map((l) => l.id).sort(), [2, 3]);
  });
});

test('the due day crosses month and year ends in UTC', async () => {
  await withService(async ({ anna, as, advance }) => {
    advance(300); // 2026-12-27
    const res = await as(anna).checkout('B1004');
    assert.strictEqual(res.status, 201, res.text);
    assert.strictEqual(res.json.loanedOn, '2026-12-27');
    assert.strictEqual(res.json.due_dt, '2027-01-17');
  });
});
