'use strict';

// splitAmount(totalCents, parts) -> array of `parts` shares in cents.
function splitAmount(totalCents, parts) {
  if (!Number.isInteger(totalCents) || totalCents < 0) throw new RangeError('totalCents must be a non-negative integer');
  if (!Number.isInteger(parts) || parts < 1) throw new RangeError('parts must be a positive integer');
  const share = Math.round(totalCents / parts);
  return Array.from({ length: parts }, () => share);
}

module.exports = { splitAmount };
