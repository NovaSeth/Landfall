'use strict';
// Protects against accepting numbers README "NIP" calls invalid: a wrong check digit, a remainder of 10, another length,
// letters or other punctuation, a prefix other than PL, and non-string input. Rejection means returning false.
const test = require('node:test');
const assert = require('node:assert');
const { isValidNip } = require('../src/nip.js');

const reject = (value, label = String(value)) => assert.strictEqual(isValidNip(value), false, label);

test('rejects a check digit that does not match', () => {
  for (const nip of ['5260001247', '5260001245', '7251821310', '9512345670', '6770002109']) reject(nip);
});

test('rejects every number whose weighted sum leaves a remainder of 10', () => {
  for (const prefix of ['123456789', '504444404']) {
    for (let digit = 0; digit <= 9; digit += 1) reject(`${prefix}${digit}`);
  }
});

test('rejects other lengths', () => {
  for (const value of ['', '526000124', '52600012461', '05260001246', '526000124600', 'PL', 'PL526000124']) reject(value, JSON.stringify(value));
});

test('rejects letters, other punctuation and other prefixes', () => {
  for (const value of ['526000A1246', '52600O1246', '5260001246PL', 'DE5260001246', 'PLPL5260001246', '526.000.12.46', '526/000/12/46', '526_000_12_46', '+5260001246', '5260001246.']) {
    reject(value);
  }
});

test('rejects non-string input, even when it looks like a valid number', () => {
  for (const value of [5260001246, 5260001246n, null, undefined, true, ['5260001246'], { toString: () => '5260001246' }]) {
    reject(value, typeof value);
  }
});
