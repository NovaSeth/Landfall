'use strict';

// Invoice numbers "FV/<seq>/<MM>/<YYYY>": one sequence per tenant and calendar month of the issue date, starting at 1.
// The last number used is kept in the store under `invoice-seq:<tenantId>:<YYYY>-<MM>` and advanced with the store's
// atomic update, so simultaneous calls, from this instance or any other, never get the same number.

const ISO_DATE = /^(\d{4})-(\d{2})-(\d{2})$/;

// Year and month exactly as written in the issue date. The date is a calendar date, not an instant: it is never
// turned into a Date in local time, so neither the server's time zone nor the current time can move it.
function issueMonth(issueDate) {
  const match = typeof issueDate === 'string' ? ISO_DATE.exec(issueDate) : null;
  if (!match) throw new RangeError(`issueDate must be an ISO date "YYYY-MM-DD", got ${JSON.stringify(issueDate)}`);
  const [, year, month, day] = match;
  const check = new Date(0);
  check.setUTCFullYear(Number(year), Number(month) - 1, Number(day));
  if (check.getUTCFullYear() !== Number(year) || check.getUTCMonth() !== Number(month) - 1 || check.getUTCDate() !== Number(day)) {
    throw new RangeError(`issueDate is not a calendar date: ${issueDate}`);
  }
  return { year, month };
}

async function nextInvoiceNumber(store, tenantId, issueDate) {
  if (typeof tenantId !== 'string' || tenantId === '') throw new TypeError('tenantId must be a non-empty string');
  const { year, month } = issueMonth(issueDate);
  const seq = await store.update(`invoice-seq:${tenantId}:${year}-${month}`, (last = 0) => last + 1);
  return `FV/${seq}/${month}/${year}`;
}

module.exports = { nextInvoiceNumber };
