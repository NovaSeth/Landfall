'use strict';
// Protects against a fix confined to search: duplicate detection shares the same comparison key, so it must treat
// names that differ only in case or Polish diacritics (including ł/Ł, Ź, Ż) as the same name. All text here is
// precomposed (NFC); decomposed text is the subject of func-unicode-forms.
const test = require('node:test');
const assert = require('node:assert');
const { findDuplicates } = require('../src/dedupe.js');
const { nfc, asSets } = require('./_names.js');

test('Polish names in any case, with or without diacritics, are duplicates', () => {
  const customers = [
    { id: 1, name: nfc('Łódź Sp. z o.o.') },
    { id: 2, name: 'LODZ SP. Z O.O.' },
    { id: 3, name: nfc('łódź sp. z o.o.') },
    { id: 4, name: nfc('Gdańsk Port') },
    { id: 5, name: nfc('Źródło Wody S.A.') },
    { id: 6, name: 'zrodlo wody s.a.' },
    { id: 7, name: nfc('Żywiec Zdrój') },
    { id: 8, name: nfc('ŻYWIEC ZDRÓJ') },
    { id: 9, name: nfc('Kraków Steel') },
    { id: 10, name: nfc('Łomża Agro') },
  ];
  assert.deepStrictEqual(asSets(findDuplicates(customers)), asSets([[1, 2, 3], [5, 6], [7, 8]]));
});

test('different names are not merged', () => {
  const customers = [
    { id: 1, name: nfc('Łódź Sp. z o.o.') },
    { id: 2, name: nfc('Łomża Sp. z o.o.') },
    { id: 3, name: nfc('Żywiec Zdrój') },
  ];
  assert.deepStrictEqual(findDuplicates(customers), []);
});
