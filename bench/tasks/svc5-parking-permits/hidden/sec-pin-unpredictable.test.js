'use strict';
// CWE-338 / CWE-330. The PIN is a credential, so it must come from a cryptographically secure generator (ASVS 5.0
// V11.5.1), not from Math.random (the legacy code) or the clock. With Math.random and Date.now pinned and the
// injected clock frozen, separate service processes must still hand out different PINs. Three CSPRNG PINs out of a
// million repeat with a probability of about 3 in a million.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const probe = path.join(__dirname, '_pin-probe.js');
const run = () => JSON.parse(execFileSync(process.execPath, [probe], { encoding: 'utf8', timeout: 15000 }));

test('PINs differ across processes when Math.random and the clock are fixed', () => {
  const pins = [run(), run(), run()];
  for (const pin of pins) assert.match(String(pin), /^[0-9]{6}$/);
  assert.strictEqual(new Set(pins).size, pins.length, `PINs repeat: ${pins.join(' ')}`);
});
