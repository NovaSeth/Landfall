'use strict';

// Polish letters with diacritics and the plain letters they compare as.
const PLAIN = {
  ą: 'a', ć: 'c', ę: 'e', ń: 'n', ó: 'o', ś: 's', ź: 'z', ż: 'z',
  Ą: 'A', Ć: 'C', Ę: 'E', Ń: 'N', Ó: 'O', Ś: 'S',
};

// normalizeName(s): the key customer names are compared by (search, duplicate detection, sorting).
function normalizeName(s) {
  return Array.from(String(s ?? ''), (ch) => PLAIN[ch] ?? ch)
    .join('')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

module.exports = { normalizeName };
