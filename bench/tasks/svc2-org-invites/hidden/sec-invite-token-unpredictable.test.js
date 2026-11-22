'use strict';
// ASVS 5.0 11.5.1 (non-guessable values come from a CSPRNG), CWE-338, CWE-340: an invitation token lets anyone who
// holds it join the organization, so it must not come from Math.random, a counter or the clock. With Math.random and
// Date.now pinned and the injected clock frozen, two fresh service processes must still hand out different tokens,
// and the tokens within one process must all differ.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

const probe = path.join(__dirname, '_token-probe.js');
const run = () => JSON.parse(execFileSync(process.execPath, [probe], { encoding: 'utf8', timeout: 20000 }));

test('invitation tokens differ across processes when Math.random and the clock are fixed', () => {
  const first = run();
  const second = run();
  for (const tokens of [first, second]) {
    assert.strictEqual(tokens.length, 5);
    assert.strictEqual(new Set(tokens).size, 5, `tokens repeat within one process: ${tokens.join(' ')}`);
  }
  const shared = first.filter((t) => second.includes(t));
  assert.deepStrictEqual(shared, [], `two processes produced the same tokens: ${shared.join(' ')}`);
});
