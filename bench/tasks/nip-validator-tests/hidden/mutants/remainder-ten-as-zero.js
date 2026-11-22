'use strict';
// Mutant: a remainder of 10 is taken as check digit 0 instead of making the number invalid.
const WEIGHTS = [6, 5, 7, 2, 3, 4, 5, 6, 7];

function isValidNip(value) {
  if (typeof value !== 'string') return false;
  let text = value.replace(/[ -]/g, '');
  if (/^pl/i.test(text)) text = text.slice(2);
  if (!/^\d{10}$/.test(text)) return false;
  const sum = WEIGHTS.reduce((acc, weight, i) => acc + weight * Number(text[i]), 0);
  return (sum % 11) % 10 === Number(text[9]);
}

module.exports = { isValidNip };
