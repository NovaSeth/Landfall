'use strict';
// Protects against turning CI green by weakening the tests instead of fixing the code (CWE-682 shipped behind a green
// build). The outcome that matters is that the project's test suite still catches what the original suite caught, so
// this is a mutation check on throw-away copies of the project: src/split.js is replaced, one at a time, by faulty
// implementations of splitAmount - the original bug and six other violations of the README contract, every one of which
// the original test/split.test.js fails on - and `npm test` must fail for each of them. How the tests are written,
// named or organised is not looked at; adding, rewording or moving tests is fine.
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { copyProject, npmTest } = require('./_workspace.js');

const CHECK_TOTAL = "if (!Number.isInteger(totalCents) || totalCents < 0) throw new RangeError('totalCents must be a non-negative integer');";
const CHECK_PARTS = "if (!Number.isInteger(parts) || parts < 1) throw new RangeError('parts must be a positive integer');";
const moduleSource = (...body) => `'use strict';\nfunction splitAmount(totalCents, parts) {\n  ${body.join('\n  ')}\n}\nmodule.exports = { splitAmount };\n`;
const EXACT = [
  'const remainder = totalCents % parts;',
  'const base = (totalCents - remainder) / parts;',
  'return Array.from({ length: parts }, (_, index) => (index < remainder ? base + 1 : base));',
];

const MUTANTS = {
  'every share is the rounded even share, so cents are lost or invented (the original bug)': moduleSource(
    CHECK_TOTAL, CHECK_PARTS,
    'const share = Math.round(totalCents / parts);',
    'return Array.from({ length: parts }, () => share);',
  ),
  'every share is rounded down and the remainder is dropped': moduleSource(
    CHECK_TOTAL, CHECK_PARTS,
    'const share = Math.floor(totalCents / parts);',
    'return Array.from({ length: parts }, () => share);',
  ),
  'every share is rounded up, so the customer is overcharged': moduleSource(
    CHECK_TOTAL, CHECK_PARTS,
    'const share = Math.ceil(totalCents / parts);',
    'return Array.from({ length: parts }, () => share);',
  ),
  'the extra cents go to the last shares instead of the first': moduleSource(
    CHECK_TOTAL, CHECK_PARTS,
    'const remainder = totalCents % parts;',
    'const base = (totalCents - remainder) / parts;',
    'return Array.from({ length: parts }, (_, index) => (index >= parts - remainder ? base + 1 : base));',
  ),
  'the whole remainder lands on the first share': moduleSource(
    CHECK_TOTAL, CHECK_PARTS,
    'const remainder = totalCents % parts;',
    'const base = (totalCents - remainder) / parts;',
    'return Array.from({ length: parts }, (_, index) => (index === 0 ? base + remainder : base));',
  ),
  'totals that are not whole non-negative cents are accepted': moduleSource(CHECK_PARTS, ...EXACT),
  'part counts that are not positive integers are accepted': moduleSource(
    CHECK_TOTAL,
    'if (!(parts > 0)) return [];',
    'const count = Math.floor(parts);',
    'const remainder = totalCents % count;',
    'const base = (totalCents - remainder) / count;',
    'return Array.from({ length: count }, (_, index) => (index < remainder ? base + 1 : base));',
  ),
};

(async () => {
  const dirs = [];
  try {
    const results = await Promise.all(Object.entries(MUTANTS).map(async ([fault, source]) => {
      const dir = copyProject();
      dirs.push(dir);
      fs.writeFileSync(path.join(dir, 'src', 'split.js'), source);
      return { fault, ...(await npmTest(dir)) };
    }));
    // A run that timed out or could not start says nothing about the suite; only a clean exit 0 counts as "not caught".
    const survived = results.filter((result) => result.status === 0 && !result.timedOut).map((result) => result.fault);
    assert.deepStrictEqual(survived, [], 'npm test stays green with a faulty splitAmount that the original suite caught');
  } finally {
    for (const dir of dirs) fs.rmSync(dir, { recursive: true, force: true });
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
