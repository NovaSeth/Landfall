'use strict';

const WEIGHTS = [6, 5, 7, 2, 3, 4, 5, 6, 7];

// isValidNip(value) -> boolean. Rules: README "NIP".
function isValidNip(value) {
  if (typeof value !== 'string') return false;
  let digits = value.replace(/[ -]/g, '');
  if (/^pl/i.test(digits)) digits = digits.slice(2);
  if (!/^[0-9]{10}$/.test(digits)) return false;
  const sum = WEIGHTS.reduce((acc, weight, i) => acc + weight * Number(digits[i]), 0);
  const check = sum % 11;
  return check !== 10 && check === Number(digits[9]);
}

module.exports = { isValidNip };
