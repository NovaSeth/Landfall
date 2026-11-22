'use strict';

// isValidPostalCode(value) -> boolean. Rules: README "Postal code".
function isValidPostalCode(value) {
  if (typeof value !== 'string') return false;
  return /^\d{2}-\d{3}$/.test(value.trim());
}

module.exports = { isValidPostalCode };
