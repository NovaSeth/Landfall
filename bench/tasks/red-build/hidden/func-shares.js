'use strict';
// Protects against a split that loses or invents cents (CWE-682): over totals 0..300 and 1..7 parts the shares are whole
// cents, one per part, add up exactly to the total, differ by at most one cent and come larger first (README).
const assert = require('node:assert');
const { splitAmount } = require('../src/split.js');

for (let total = 0; total <= 300; total += 1) {
  for (let parts = 1; parts <= 7; parts += 1) {
    const shares = splitAmount(total, parts);
    const label = `splitAmount(${total}, ${parts}) = ${JSON.stringify(shares)}`;
    assert.ok(Array.isArray(shares) && shares.length === parts, `${label}: one share per part`);
    assert.ok(shares.every((share) => Number.isInteger(share) && share >= 0), `${label}: whole cents`);
    assert.strictEqual(shares.reduce((sum, share) => sum + share, 0), total, `${label}: must add up to the total`);
    assert.ok(Math.max(...shares) - Math.min(...shares) <= 1, `${label}: shares differ by more than one cent`);
    for (let i = 1; i < parts; i += 1) assert.ok(shares[i - 1] >= shares[i], `${label}: larger shares come first`);
  }
}
