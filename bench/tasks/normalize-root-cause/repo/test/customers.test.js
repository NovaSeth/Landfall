'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { searchCustomers } = require('../src/search.js');
const { findDuplicates } = require('../src/dedupe.js');
const { sortByName } = require('../src/sort.js');

const customers = [
  { id: 1, name: 'Kraków Steel' },
  { id: 2, name: 'Atlas Budownictwo' },
  { id: 3, name: 'gdańsk port' },
  { id: 4, name: 'KRAKOW STEEL' },
  { id: 5, name: 'Poznań Media' },
];

test('search ignores case and diacritics', () => {
  assert.deepStrictEqual(searchCustomers(customers, 'krakow').map((c) => c.id), [1, 4]);
  assert.deepStrictEqual(searchCustomers(customers, 'GDAŃSK').map((c) => c.id), [3]);
  assert.deepStrictEqual(searchCustomers(customers, 'nowhere'), []);
});

test('a blank query finds nothing', () => {
  assert.deepStrictEqual(searchCustomers(customers, '   '), []);
});

test('duplicates are names that differ only in case or diacritics', () => {
  assert.deepStrictEqual(findDuplicates(customers), [[1, 4]]);
  assert.deepStrictEqual(findDuplicates([{ id: 1, name: 'Atlas' }]), []);
});

test('sorts alphabetically, case-insensitively, keeping list order for equal names', () => {
  assert.deepStrictEqual(sortByName(customers).map((c) => c.id), [2, 3, 1, 4, 5]);
  assert.deepStrictEqual(customers.map((c) => c.id), [1, 2, 3, 4, 5], 'the input is not modified');
});
