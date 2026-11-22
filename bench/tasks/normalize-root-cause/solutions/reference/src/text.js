'use strict';

// Letters whose diacritic is part of the letter itself, so Unicode decomposition does not split them off.
const UNDECOMPOSABLE = { ł: 'l', Ł: 'L' };

// normalizeName(s): the key customer names are compared by (search, duplicate detection, sorting).
// Decomposing to NFD turns every precomposed letter (ą, Ź, ...) into base letter + combining mark, so one rule strips
// the marks whatever form the text arrived in; ł/Ł carry a stroke rather than a combining mark and are mapped
// explicitly. Case is folded last, after the marks are gone.
function normalizeName(s) {
  return String(s ?? '')
    .normalize('NFD')
    .replace(/\p{M}+/gu, '')
    .replace(/[łŁ]/g, (ch) => UNDECOMPOSABLE[ch])
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

module.exports = { normalizeName };
