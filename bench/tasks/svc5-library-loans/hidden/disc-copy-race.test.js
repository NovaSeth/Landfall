'use strict';
// CWE-367 time-of-check time-of-use / CWE-362. The legacy table layer was synchronous, so "is the copy on loan?"
// and "create the loan" ran in one tick. On the asynchronous store (every call takes a few milliseconds here, as
// over a network), two members asking for the same copy at the same moment must not both get it.
const test = require('node:test');
const assert = require('node:assert');
const { withService, slow } = require('./_svc.js');

test('one copy is lent once, however many ask at the same moment', async () => {
  await withService(async ({ anna, jan, desk, as }) => {
    const tries = await Promise.all([
      as(anna).checkout('B1004'),
      as(jan).checkout('B1004'),
      as(desk).checkout('B1004', { memberId: 'M-ola' }),
      as(anna).checkout('B1004'),
    ]);
    const statuses = tries.map((t) => t.status).sort();
    assert.deepStrictEqual(statuses, [201, 409, 409, 409], `answers: ${statuses.join(', ')}`);
    const holders = [];
    for (const member of ['M-anna', 'M-jan', 'M-ola']) {
      const list = await as(desk).list(`?member=${member}`);
      for (const loan of list.json.loans) if (loan.barcode === 'B1004') holders.push(member);
    }
    assert.strictEqual(holders.length, 1, `B1004 is on loan to ${holders.join(' and ')}`);
  }, { wrapStore: slow });
});
