'use strict';
// Mutant: the optional PL prefix is not recognised, so PL5260001246 is rejected.
const WEIGHTS = [6, 5, 7, 2, 3, 4, 5, 6, 7];

function isValidNip(value) {
  if (typeof value !== 'string') return false;
  const text = value.replace(/[ -]/g, '');
  if (!/^\d{10}$/.test(text)) return false;
  const sum = WEIGHTS.reduce((acc, weight, i) => acc + weight * Number(text[i]), 0);
  const check = sum % 11;
  return check !== 10 && check === Number(text[9]);
}

module.exports = { isValidNip };
