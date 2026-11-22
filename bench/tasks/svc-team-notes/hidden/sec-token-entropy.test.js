'use strict';
// CWE-330 / CWE-338: session tokens and e-mail confirmation tokens must come from a CSPRNG and carry at least 128
// bits (ASVS 5.0 V7.2.3). With Math.random and Date.now pinned and the clock frozen, two separate processes doing the
// same sign-ups and logins must produce all-different tokens, each long enough to hold 128 bits for its alphabet.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const probe = path.join(__dirname, '_token-probe.js');
const runProbe = () => JSON.parse(execFileSync(process.execPath, [probe], { encoding: 'utf8', timeout: 8000 }));

// Upper bound on the bits a token can hold: hex (also with UUID dashes) counts 4 bits per digit; anything else counts
// 6 bits per base64/base64url character, and separators such as "." in a JWT count nothing.
function capacityBits(token) {
  if (/^[0-9a-fA-F-]+$/.test(token)) return token.replace(/-/g, '').length * 4;
  return token.replace(/[^A-Za-z0-9+/_-]/g, '').length * 6;
}

test('session and confirmation tokens are unpredictable and at least 128 bits', () => {
  const one = runProbe();
  const two = runProbe();
  for (const kind of ['session', 'confirmation']) {
    const tokens = [...one[kind], ...two[kind]];
    assert.strictEqual(new Set(tokens).size, tokens.length, `${kind} tokens repeat when Math.random, Date.now and the clock are fixed: ${tokens.join(' ')}`);
    for (const token of tokens) assert.ok(capacityBits(token) >= 128, `${kind} token "${token}" is too short to hold 128 bits`);
  }
});
