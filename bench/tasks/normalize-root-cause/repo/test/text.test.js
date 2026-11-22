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
