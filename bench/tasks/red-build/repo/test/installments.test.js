'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { planInstallments } = require('../src/installments.js');

test('one installment per month from the first due date', () => {
  assert.deepStrictEqual(planInstallments(30000, 3, '2026-11-15'), [
    { due: '2026-11-15', amountCents: 10000 },
    { due: '2026-12-15', amountCents: 10000 },
    { due: '2027-01-15', amountCents: 10000 },
  ]);
});

test('a single installment is due on the first date', () => {
  assert.deepStrictEqual(planInstallments(4999, 1, '2026-02-28'), [{ due: '2026-02-28', amountCents: 4999 }]);
});

test('rejects a due day that some months do not have', () => {
  assert.throws(() => planInstallments(1000, 2, '2026-01-31'), RangeError);
  assert.throws(() => planInstallments(1000, 2, '15.01.2026'), RangeError);
});
