'use strict';
const { splitAmount } = require('./split.js');

// planInstallments(totalCents, count, firstDue) -> [{ due: 'YYYY-MM-DD', amountCents }], one installment per month
// starting on firstDue. The day of month must be 1 to 28 so that every month has it.
function planInstallments(totalCents, count, firstDue) {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(firstDue);
  if (!match || Number(match[3]) < 1 || Number(match[3]) > 28) throw new RangeError('firstDue must be YYYY-MM-DD with day 1 to 28');
  const [year, month, day] = match.slice(1).map(Number);
  return splitAmount(totalCents, count).map((amountCents, index) => ({
    due: new Date(Date.UTC(year, month - 1 + index, day)).toISOString().slice(0, 10),
    amountCents,
  }));
}

module.exports = { planInstallments };
