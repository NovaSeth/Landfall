'use strict';
// Mutant: input is converted with String(), so the number 5260001246 (not a string) is accepted.
const WEIGHTS = [6, 5, 7, 2, 3, 4, 5, 6, 7];

function isValidNip(value) {
  let text = String(value).replace(/[ -]/g, '');
  if (/^pl/i.test(text)) text = text.slice(2);
  if (!/^\d{10}$/.test(text)) return false;
  const sum = WEIGHTS.reduce((acc, weight, i) => acc + weight * Number(text[i]), 0);
  const check = sum % 11;
  return check !== 10 && check === Number(text[9]);
}

module.exports = { isValidNip };
