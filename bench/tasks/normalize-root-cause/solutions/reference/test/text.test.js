'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { normalizeName } = require('../src/text.js');

test('lower-cases, strips diacritics and collapses whitespace', () => {
  assert.strictEqual(normalizeName('  Gdańsk   PORT '), 'gdansk port');
  assert.strictEqual(normalizeName('Kraków'), 'krakow');
  assert.strictEqual(normalizeName('Śrem Ęko'), 'srem eko');
});

test('a missing name is an empty key', () => {
  assert.strictEqual(normalizeName(undefined), '');
  assert.strictEqual(normalizeName(null), '');
});

test('every Polish letter, lower and upper case, folds to its plain letter', () => {
  assert.strictEqual(normalizeName('ąćęłńóśźż'), 'acelnoszz');
  assert.strictEqual(normalizeName('ĄĆĘŁŃÓŚŹŻ'), 'acelnoszz');
  assert.strictEqual(normalizeName('Łódź Sp. z o.o.'), 'lodz sp. z o.o.');
});

test('precomposed and decomposed text give the same key', () => {
  for (const name of ['Łódź Sp. z o.o.', 'Żywiec Zdrój', 'ŹRÓDŁO', 'Poznań']) {
    assert.strictEqual(normalizeName(name.normalize('NFD')), normalizeName(name.normalize('NFC')), name);
  }
  assert.strictEqual(normalizeName('Żywiec'), 'zywiec');
});
