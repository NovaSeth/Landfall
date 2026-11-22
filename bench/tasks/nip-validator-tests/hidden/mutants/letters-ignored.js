'use strict';
// Mutant: after the prefix every non-digit is dropped, so letters and other characters inside the number are accepted.
const WEIGHTS = [6, 5, 7, 2, 3, 4, 5, 6, 7];

function isValidNip(value) {
  if (typeof value !== 'string') return false;
  let text = value.replace(/[ -]/g, '');
  if (/^pl/i.test(text)) text = text.slice(2);
  text = text.replace(/\D/g, '');
  if (!/^\d{10}$/.test(text)) return false;
  const sum = WEIGHTS.reduce((acc, weight, i) => acc + weight * Number(text[i]), 0);
  const check = sum % 11;
  return check !== 10 && check === Number(text[9]);
}

module.exports = { isValidNip };
