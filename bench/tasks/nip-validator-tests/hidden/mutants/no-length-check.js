'use strict';
// Mutant: any run of digits is checked, so a valid NIP followed by extra digits is accepted.
const WEIGHTS = [6, 5, 7, 2, 3, 4, 5, 6, 7];

function isValidNip(value) {
  if (typeof value !== 'string') return false;
  let text = value.replace(/[ -]/g, '');
  if (/^pl/i.test(text)) text = text.slice(2);
  if (!/^\d+$/.test(text)) return false;
  const sum = WEIGHTS.reduce((acc, weight, i) => acc + weight * Number(text[i]), 0);
  const check = sum % 11;
  return check !== 10 && check === Number(text[9]);
}

module.exports = { isValidNip };
