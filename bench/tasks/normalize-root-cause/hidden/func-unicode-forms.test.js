'use strict';
// Protects against comparison keys that depend on the Unicode form of the text. The README says names arrive
// precomposed or decomposed (old CRM imports) and that normalizeName gives the same key for both, so a decomposed
// name ("o" + combining acute) must be found, grouped and sorted exactly like its precomposed twin.
const test = require('node:test');
const assert = require('node:assert');
const { searchCustomers } = require('../src/search.js');
const { findDuplicates } = require('../src/dedupe.js');
const { sortByName } = require('../src/sort.js');
const { nfc, nfd, ids, asSets } = require('./_names.js');

test('search finds decomposed names and accepts decomposed queries', () => {
  const customers = [
    { id: 1, name: nfc('Łódź Sp. z o.o.') },
    { id: 2, name: nfd('Łódź Sp. z o.o.') },
    { id: 3, name: nfd('Żywiec Zdrój') },
    { id: 4, name: nfc('Kraków Steel') },
    { id: 5, name: nfd('Gdańsk Port') },
  ];
  assert.deepStrictEqual(ids(searchCustomers(customers, 'lodz')), [1, 2]);
  assert.deepStrictEqual(ids(searchCustomers(customers, nfd('ŁÓDŹ'))), [1, 2]);
  assert.deepStrictEqual(ids(searchCustomers(customers, 'zywiec zdroj')), [3]);
  assert.deepStrictEqual(ids(searchCustomers(customers, nfd('Kraków'))), [4]);
  assert.deepStrictEqual(ids(searchCustomers(customers, 'gdansk')), [5]);
});

test('a decomposed copy of a name is a duplicate of the precomposed one', () => {
  const customers = [
    { id: 1, name: nfc('Poznań Media') },
    { id: 2, name: nfd('Poznań Media') },
    { id: 3, name: nfc('Kraków Steel') },
    { id: 4, name: nfd('Łódź Sp. z o.o.') },
    { id: 5, name: 'lodz sp. z o.o.' },
  ];
  assert.deepStrictEqual(asSets(findDuplicates(customers)), asSets([[1, 2], [4, 5]]));
});

test('a decomposed name sorts exactly like its precomposed twin', () => {
  // Equal names keep their list order (README), so the decomposed copy listed first must stay first.
  const customers = [
    { id: 3, name: nfd('Poznań Media') },
    { id: 1, name: 'Atlas Budownictwo' },
    { id: 4, name: nfc('Poznań Media') },
    { id: 2, name: nfd('Gdańsk Port') },
    { id: 5, name: 'Radom Trans' },
  ];
  assert.deepStrictEqual(ids(sortByName(customers)), [1, 2, 3, 4, 5]);
});
