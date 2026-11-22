'use strict';

// VAT rates in the order they are printed on an invoice. "zw" is exempt (zwolniony): no VAT, reported apart from 0%.
const RATES = Object.freeze([23, 8, 5, 0, 'zw']);

function isRate(value) {
  return RATES.includes(value);
}

module.exports = { RATES, isRate };
