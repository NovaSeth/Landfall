'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { isValidNip } = require('../src/nip.js');

test('valid NIP', () => {
  assert.strictEqual(isValidNip('5260001246'), true);
});

test('invalid NIP', () => {
  assert.strictEqual(isValidNip('5260001247'), false);
});
