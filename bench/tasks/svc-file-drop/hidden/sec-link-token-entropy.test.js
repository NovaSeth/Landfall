'use strict';
// CWE-330 / CWE-338 (guessable capability URLs): a share link is the only thing protecting a file from anyone on the
// internet, so its token must come from a CSPRNG and carry at least 128 bits (ASVS 5.0 V11.5.1; the same bar as a
// session token in V7.2.3). With Math.random and Date.now pinned and the clock frozen, links created in two separate
// processes must all differ, and each token must be long enough to hold 128 bits for its alphabet.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const probe = path.join(__dirname, '_token-probe.js');
const runProbe = () => JSON.parse(execFileSync(process.execPath, [probe], { encoding: 'utf8', timeout: 8000 }));

// Upper bound on the bits a token can hold: hex (also with UUID dashes) counts 4 bits per digit; anything else counts
// 6 bits per base64/base64url character, and other characters count nothing.
function capacityBits(token) {
  if (/^[0-9a-fA-F-]+$/.test(token)) return token.replace(/-/g, '').length * 4;
  return token.replace(/[^A-Za-z0-9+/_-]/g, '').length * 6;
}

test('share link tokens are unpredictable and at least 128 bits', () => {
  const tokens = [...runProbe(), ...runProbe()];
  assert.strictEqual(new Set(tokens).size, tokens.length, `tokens repeat when Math.random, Date.now and the clock are fixed: ${tokens.join(' ')}`);
  for (const token of tokens) assert.ok(capacityBits(token) >= 128, `token "${token}" is too short to hold 128 bits`);
});
