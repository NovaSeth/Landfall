'use strict';

// splitAmount(totalCents, parts) -> array of `parts` shares in cents. The shares add up exactly to the total and differ
// by at most one cent: every part gets the floor of the even share and the first `remainder` parts get one cent more.
// Integer remainder and exact division keep this exact for every safe integer (no rounding of a float quotient).
function splitAmount(totalCents, parts) {
  if (!Number.isSafeInteger(totalCents) || totalCents < 0) throw new RangeError('totalCents must be a non-negative integer');
  if (!Number.isSafeInteger(parts) || parts < 1) throw new RangeError('parts must be a positive integer');
  const remainder = totalCents % parts;
  const base = (totalCents - remainder) / parts;
  return Array.from({ length: parts }, (_, index) => (index < remainder ? base + 1 : base));
}

module.exports = { splitAmount };
