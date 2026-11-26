'use strict';
// CWE-338 / CWE-340 (RFC 8628 sections 5.1 and 5.2; ASVS 5.0 V11.5.1 and V6.5.3): the device code and the access token are
// bearer secrets and the user code is the one thing between a stranger and someone else's pairing, so all three come
// from a cryptographically secure generator. The old module used Math.random. With Math.random and Date.now pinned
// and the injected clock frozen, separate service processes must still hand out different codes and tokens.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { execFileSync } = require('node:child_process');
const { USER_CODE } = require('./_svc.js');

const probe = path.join(__dirname, '_codes-probe.js');
const runProbe = () => JSON.parse(execFileSync(process.execPath, [probe], { encoding: 'utf8', timeout: 15000 }));

test('codes and tokens differ across processes when Math.random and the clock are fixed', () => {
  const runs = [runProbe(), runProbe(), runProbe()];
  for (const run of runs) assert.match(run.user_code, USER_CODE);
  for (const field of ['device_code', 'user_code', 'access_token']) {
    const values = runs.map((r) => r[field]);
    assert.strictEqual(new Set(values).size, values.length, `${field} repeats across processes: ${values.join(' ')}`);
  }
});
