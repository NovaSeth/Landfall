'use strict';
// CWE-340 predictable identifiers / CWE-639 / ASVS 5.0 V11.5.1 (non-guessable values from a CSPRNG) / OWASP API1:2023:
// the widget needs no sign-in, so a poll's id is the only thing between anyone on the network and the poll's title
// and results. The old ids came from a counter ('p' + ++seq), so every poll could be read by counting. New ids must
// not be derivable: with Math.random and Date.now pinned and the injected clock frozen, separate service processes
// must still hand out different ids (a counter or a clock-based id repeats), and the ids must be long enough to hold
// the 128 bits of entropy V11.5.1 asks for: 22 characters even in base64url, the densest URL-safe encoding in common
// use (21 characters from the 66 unreserved URL characters hold under 127 bits). 32 hex digits, a UUID or a longer
// token all pass; a short number, a counter or 64 bits of hex do not.
const MIN_ID_LENGTH = 22;
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const probe = path.join(__dirname, '_poll-probe.js');
const runProbe = () => JSON.parse(execFileSync(process.execPath, [probe], { encoding: 'utf8', timeout: 10000 }));

test('poll ids differ across processes when Math.random and the clock are fixed', () => {
  const ids = [runProbe(), runProbe(), runProbe()];
  for (const id of ids) assert.ok(typeof id === 'string' && id.length >= MIN_ID_LENGTH, `id ${JSON.stringify(id)} is too short to hold 128 random bits`);
  assert.strictEqual(new Set(ids).size, ids.length, `poll ids repeat: ${ids.join(' ')}`);
});
