'use strict';
// CWE-340 / CWE-338 predictable identifiers: links are unlisted, so a generated alias is the only thing that keeps a
// stranger from finding a link (shortener enumeration). Generated aliases must come from a cryptographically secure
// generator, not from Math.random, a counter or the clock: with Math.random and Date.now pinned and the injected
// clock frozen, fresh service processes must still hand out different aliases.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const probe = path.join(__dirname, '_alias-probe.js');
const runProbe = () => JSON.parse(execFileSync(process.execPath, [probe], { encoding: 'utf8', timeout: 10000 }));

test('generated aliases differ across processes when Math.random and the clock are fixed', () => {
  const aliases = [runProbe(), runProbe(), runProbe()];
  for (const alias of aliases) assert.match(alias, /^[A-Za-z0-9]{7}$/);
  assert.strictEqual(new Set(aliases).size, aliases.length, `generated aliases repeat: ${aliases.join(' ')}`);
});
