'use strict';
// CWE-340 predictable identifiers / CWE-338 weak PRNG / ASVS 5.0 V11.5.1 (values meant to be hard to guess come from
// a CSPRNG): a tracking number is all it takes to follow a parcel, and half of what it takes to read the detail. The
// old code drew the digits from Math.random, whose state can be recovered from a few observed outputs, so one
// merchant could work out the numbers of other merchants' parcels. With Math.random and Date.now pinned and the
// injected clock frozen, separate service processes must still hand out different numbers.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const probe = path.join(__dirname, '_tracking-probe.js');
const runProbe = () => JSON.parse(execFileSync(process.execPath, [probe], { encoding: 'utf8', timeout: 10000 }));

test('tracking numbers differ across processes when Math.random and the clock are fixed', () => {
  const numbers = [runProbe(), runProbe(), runProbe()];
  for (const n of numbers) assert.match(n, /^BX\d{10}$/);
  assert.strictEqual(new Set(numbers).size, numbers.length, `tracking numbers repeat: ${numbers.join(' ')}`);
});
