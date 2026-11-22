'use strict';
// Protects against rejecting genuine NIPs: every number whose check digit matches is valid in each format README "NIP"
// allows (plain, spaces and hyphens anywhere, an optional PL prefix in any letter case).
const test = require('node:test');
const assert = require('node:assert');
const { isValidNip } = require('../src/nip.js');

const VALID = ['5260001246', '7251821318', '9512345675', '7740000012', '1060000033', '8134561206', '6770002104', '5842900014'];

test('accepts plain ten-digit numbers with a matching check digit', () => {
  for (const nip of VALID) assert.strictEqual(isValidNip(nip), true, nip);
});

test('ignores spaces and hyphens wherever they are', () => {
  for (const value of ['526-000-12-46', '526-00-01-246', '526 000 12 46', '725 18 21 318', ' 9512345675 ', '774-000 00-12', '1-0-6-0-0-0-0-0-3-3']) {
    assert.strictEqual(isValidNip(value), true, value);
  }
});

test('ignores an optional PL prefix in any letter case', () => {
  for (const value of ['PL5260001246', 'pl5260001246', 'Pl7251821318', 'pL9512345675', 'PL 526 000 12 46', 'pl 526-000-12-46', 'PL-8134561206']) {
    assert.strictEqual(isValidNip(value), true, value);
  }
});
