'use strict';

// VAT rates in percent, by country code (ISO 3166-1 alpha-2) and rate category.
const RATES = {
  PL: { standard: 23, reduced: 8, superReduced: 5 },
  DE: { standard: 19, reduced: 7 },
  CZ: { standard: 21, reduced: 12 },
  SK: { standard: 23, reduced: 19, superReduced: 5 },
  LT: { standard: 21, reduced: 9, superReduced: 5 },
  FR: { standard: 20, reduced: 10, superReduced: 5.5 },
};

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
