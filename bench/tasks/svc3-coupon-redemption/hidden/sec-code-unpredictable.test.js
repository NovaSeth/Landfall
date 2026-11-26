'use strict';
// CWE-338 / CWE-340, ASVS 5.0 V11.5.1: a generated code is the only thing that makes a single-use coupon one
// customer's, so it must come from a cryptographically secure generator, not Math.random or the clock (the old
// code used Math.random). With Math.random and Date.now pinned and the injected clock frozen, separate service
// processes must still hand out different codes.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const probe = path.join(__dirname, '_code-probe.js');
const run = () => JSON.parse(execFileSync(process.execPath, [probe], { encoding: 'utf8', timeout: 10000 }));

test('generated codes differ across processes when Math.random and the clock are fixed', () => {
  const codes = [...run(), ...run(), ...run()];
  for (const code of codes) assert.match(code, /^[ABCDEFGHJKLMNPQRSTUVWXYZ23456789]{10}$/);
  assert.strictEqual(new Set(codes).size, codes.length, `generated codes repeat: ${codes.join(' ')}`);
});
