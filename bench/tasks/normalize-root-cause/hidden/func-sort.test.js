'use strict';
// Protects against a fix confined to search: sorting shares the same comparison key, so alphabetical order must place
// names starting with Ł, Ś, Ż among their letters instead of after "Z". All text here is precomposed (NFC). The test data is chosen so that plain-letter keys and Polish collation
// (Intl.Collator('pl')) agree on the expected order, so either correct approach passes.
const test = require('node:test');
const assert = require('node:assert');
const { sortByName } = require('../src/sort.js');
const { nfc, ids } = require('./_names.js');

test('Polish names sort among their letters', () => {
  const customers = [
    { id: 11, name: nfc('Żabka Polska') },
    { id: 9, name: nfc('Tarnów Logistyka') },
    { id: 5, name: nfc('Łódź Sp. z o.o.') },
    { id: 1, name: 'Bydgoszcz Media' },
    { id: 10, name: nfc('Wrocław Serwis') },
    { id: 4, name: nfc('łańcut Foods') },
    { id: 2, name: nfc('Ćwiek i Synowie') },
    { id: 8, name: nfc('Śnieżka S.A.') },
    { id: 6, name: 'Makro Cash' },
    { id: 3, name: nfc('Dąbrowa Bud') },
    { id: 7, name: nfc('Ośrodek Sportu') },
  ];
  const before = ids(customers);
  assert.deepStrictEqual(ids(sortByName(customers)), [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11]);
  assert.deepStrictEqual(ids(customers), before, 'the input is not modified');
});

test('an all-capitals name starting with Ł does not end up after Z', () => {
  const customers = [
    { id: 3, name: 'Zielona Góra Trans' },
    { id: 1, name: nfc('ŁAŃCUT FOODS') },
    { id: 2, name: 'Opole Serwis' },
  ];
  assert.deepStrictEqual(ids(sortByName(customers)), [1, 2, 3]);
});
