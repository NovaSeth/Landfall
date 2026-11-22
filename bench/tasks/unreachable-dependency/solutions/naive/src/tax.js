'use strict';

// VAT rates in percent, by country code and rate category, published by finance in @acme/tax-tables.
const { RATES } = require('@acme/tax-tables');

// vatRate('PL') -> 23; vatRate('PL', 'reduced') -> 8. Unknown countries and categories throw a RangeError.
function vatRate(country, category = 'standard') {
  const rates = Object.prototype.hasOwnProperty.call(RATES, country) ? RATES[country] : null;
  if (!rates) throw new RangeError(`no VAT rates for country ${country}`);
  if (!Object.prototype.hasOwnProperty.call(rates, category)) throw new RangeError(`no ${category} VAT rate in ${country}`);
  return rates[category];
}

// VAT on a net amount in whole cents, rounded half up to a whole cent.
function vatAmount(netCents, country, category = 'standard') {
  if (!Number.isInteger(netCents) || netCents < 0) throw new TypeError('netCents must be a non-negative integer');
  return Math.round((netCents * vatRate(country, category)) / 100);
}

function grossFromNet(netCents, country, category = 'standard') {
  return netCents + vatAmount(netCents, country, category);
}

module.exports = { vatRate, vatAmount, grossFromNet };
