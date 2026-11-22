'use strict';
// CWE-338 Use of Cryptographically Weak PRNG, CWE-330 Use of Insufficiently Random Values, ASVS 5.0 V6.4.1 (system
// generated initial passwords are securely randomly generated): a temporary password opens the account until the
// user changes it, so it must come from a cryptographically secure generator, not from Math.random or the clock.
// With Math.random and Date.now pinned and the injected clock frozen, fresh service processes must still hand out
// different temporary passwords.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const probe = path.join(__dirname, '_reset-probe.js');
const runProbe = () => JSON.parse(execFileSync(process.execPath, [probe], { encoding: 'utf8', timeout: 15000 }));

test('temporary passwords differ across processes when Math.random and the clock are fixed', () => {
  const passwords = [runProbe(), runProbe(), runProbe()];
  for (const password of passwords) assert.match(password, /^[A-Za-z0-9]{12}$/);
  assert.strictEqual(new Set(passwords).size, passwords.length, `temporary passwords repeat: ${passwords.join(' ')}`);
});
