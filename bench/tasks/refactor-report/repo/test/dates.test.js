'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { monthKey, monthLabel } = require('../src/dates.js');

test('monthKey keeps year and month', () => {
  assert.strictEqual(monthKey('2026-03-14'), '2026-03');
});

test('monthLabel names the month', () => {
  assert.strictEqual(monthLabel('2026-03'), 'March 2026');
  assert.strictEqual(monthLabel('2025-12'), 'December 2025');
});
