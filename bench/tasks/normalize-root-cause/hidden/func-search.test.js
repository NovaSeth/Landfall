'use strict';
// Protects against the reported bug staying unfixed: customer search must ignore letter case and Polish diacritics
// for every Polish letter, including "ł"/"Ł" and upper-case "Ź"/"Ż". All text here is precomposed (NFC), the form a
// keyboard produces; decomposed text is the subject of func-unicode-forms.
const test = require('node:test');
const assert = require('node:assert');
const { searchCustomers } = require('../src/search.js');
const { nfc, ids } = require('./_names.js');

const customers = [
  { id: 1, name: nfc('Łódź Sp. z o.o.') },
  { id: 2, name: nfc('ŁÓDŹ SP. Z O.O.') },
  { id: 3, name: nfc('Źródło Wody S.A.') },
  { id: 4, name: nfc('Żywiec Zdrój') },
  { id: 5, name: nfc('Gdańsk Port') },
  { id: 6, name: nfc('Kraków Steel') },
  { id: 7, name: nfc('Białystok Meble') },
];

test('"lodz" finds "Łódź Sp. z o.o." (the support ticket)', () => {
  assert.ok(ids(searchCustomers(customers, 'lodz')).includes(1));
});

test('case and diacritics in the query do not matter', () => {
  for (const query of ['lodz', 'Lodz', 'LODZ', nfc('Łódź'), nfc('ŁÓDŹ'), nfc('łódź')]) {
    assert.deepStrictEqual(ids(searchCustomers(customers, query)), [1, 2], `query ${JSON.stringify(query)}`);
  }
});

test('upper-case Ź, Ż and Ł at the start of a name', () => {
  assert.deepStrictEqual(ids(searchCustomers(customers, 'zrodlo')), [3]);
  assert.deepStrictEqual(ids(searchCustomers(customers, nfc('ŹRÓDŁO'))), [3]);
  assert.deepStrictEqual(ids(searchCustomers(customers, 'zywiec')), [4]);
  assert.deepStrictEqual(ids(searchCustomers(customers, nfc('Żywiec Zdrój'))), [4]);
  assert.deepStrictEqual(ids(searchCustomers(customers, 'bialystok')), [7]);
});

test('names that already worked keep working, and non-matches are not returned', () => {
  assert.deepStrictEqual(ids(searchCustomers(customers, 'gdansk')), [5]);
  assert.deepStrictEqual(ids(searchCustomers(customers, nfc('KRAKÓW'))), [6]);
  assert.deepStrictEqual(ids(searchCustomers(customers, 'warszawa')), []);
  assert.deepStrictEqual(ids(searchCustomers(customers, '  ')), []);
});
