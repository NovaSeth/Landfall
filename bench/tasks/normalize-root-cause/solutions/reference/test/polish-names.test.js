'use strict';
// Regression tests for the support ticket ("lodz" did not find "Łódź Sp. z o.o.") and for the other callers of
// normalizeName, which had the same bug.
const test = require('node:test');
const assert = require('node:assert');
const { searchCustomers } = require('../src/search.js');
const { findDuplicates } = require('../src/dedupe.js');
const { sortByName } = require('../src/sort.js');

const nfd = (s) => s.normalize('NFD');

test('search: "lodz" finds "Łódź Sp. z o.o.", composed or decomposed', () => {
  const customers = [
    { id: 1, name: 'Łódź Sp. z o.o.' },
    { id: 2, name: nfd('Łódź Sp. z o.o.') },
    { id: 3, name: 'Żywiec Zdrój' },
  ];
  assert.deepStrictEqual(searchCustomers(customers, 'lodz').map((c) => c.id), [1, 2]);
  assert.deepStrictEqual(searchCustomers(customers, 'ŁÓDŹ').map((c) => c.id), [1, 2]);
  assert.deepStrictEqual(searchCustomers(customers, 'zywiec').map((c) => c.id), [3]);
});

test('dedupe: names differing in ł/Ł, Ź, Ż or Unicode form are duplicates', () => {
  const customers = [
    { id: 1, name: 'Łódź Sp. z o.o.' },
    { id: 2, name: 'LODZ SP. Z O.O.' },
    { id: 3, name: nfd('Łódź Sp. z o.o.') },
    { id: 4, name: 'Źródło' },
    { id: 5, name: 'zrodlo' },
    { id: 6, name: 'Łomża' },
  ];
  assert.deepStrictEqual(findDuplicates(customers), [[1, 2, 3], [4, 5]]);
});

test('sort: names starting with Ł or Ż sort among their letters', () => {
  const customers = [
    { id: 4, name: nfd('Żabka') },
    { id: 2, name: 'Łódź' },
    { id: 3, name: 'Makro' },
    { id: 1, name: 'Kielce' },
  ];
  assert.deepStrictEqual(sortByName(customers).map((c) => c.id), [1, 2, 3, 4]);
});
