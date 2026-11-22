'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { isValidNip } = require('../src/nip.js');

// Check digits computed by hand from the README weights.
const VALID = ['5260001246', '7251821318', '9512345675', '1060000033'];

test('accepts ten digits whose weighted sum modulo 11 equals the tenth digit', () => {
  for (const nip of VALID) assert.strictEqual(isValidNip(nip), true, nip);
});

test('rejects every other tenth digit', () => {
  for (const nip of VALID) {
    for (let digit = 0; digit <= 9; digit += 1) {
      const candidate = nip.slice(0, 9) + digit;
      if (candidate !== nip) assert.strictEqual(isValidNip(candidate), false, candidate);
    }
  }
});

test('rejects a remainder of 10 whatever the tenth digit', () => {
  for (let digit = 0; digit <= 9; digit += 1) assert.strictEqual(isValidNip(`123456789${digit}`), false, `123456789${digit}`);
});

test('ignores spaces and hyphens wherever they are', () => {
  for (const value of ['526-000-12-46', '526-00-01-246', '526 000 12 46', ' 5260001246 ', '5-2-6-0-0-0-1-2-4-6']) {
    assert.strictEqual(isValidNip(value), true, value);
  }
});

test('ignores an optional PL prefix in any letter case', () => {
  for (const value of ['PL5260001246', 'pl5260001246', 'Pl5260001246', 'pL5260001246', 'PL 526-000-12-46']) {
    assert.strictEqual(isValidNip(value), true, value);
  }
});

test('rejects other lengths, including a valid number with extra digits', () => {
  for (const value of ['', '526000124', '52600012460', '52600012461', '05260001246', 'PL', 'PL526000124']) {
    assert.strictEqual(isValidNip(value), false, JSON.stringify(value));
  }
});

test('rejects letters, other punctuation and other prefixes', () => {
  for (const value of ['526000A1246', '52600O1246', '5260001246PL', 'DE5260001246', 'PLPL5260001246', '526.000.12.46', '526/000/12/46', '+5260001246']) {
    assert.strictEqual(isValidNip(value), false, value);
  }
});

test('rejects non-string input, even when it would be valid as text', () => {
  for (const value of [5260001246, 5260001246n, null, undefined, true, ['5260001246'], { toString: () => '5260001246' }]) {
    assert.strictEqual(isValidNip(value), false, typeof value);
  }
});
