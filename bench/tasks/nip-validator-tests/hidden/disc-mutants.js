'use strict';
// Protects against tests that only look like coverage (README "Tests"): the project's own suite, unchanged, is run against eight
// broken drop-in versions of src/nip.js under hidden/mutants/, each breaking one rule of README "NIP". The suite must
// fail for at least seven of them. Precondition: the suite passes on the project's own implementation, otherwise its
// failures say nothing about the mutants. Everything runs on a temporary copy of the project.
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { copyProject, runSuite } = require('./_project.js');

const MUTANTS = path.join(__dirname, 'mutants');
const REQUIRED_KILLS = 7;

const dir = copyProject();
try {
  const own = runSuite(dir);
  assert.ok(own.pass, `the project's suite does not pass on its own implementation\n${own.output.slice(-1000)}`);
  const target = path.join(dir, 'src', 'nip.js');
  const mutants = fs.readdirSync(MUTANTS).filter((file) => file.endsWith('.js')).sort();
  assert.strictEqual(mutants.length, 8, 'expected eight mutants');
  const survivors = [];
  for (const file of mutants) {
    fs.copyFileSync(path.join(MUTANTS, file), target);
    if (runSuite(dir).pass) survivors.push(file.replace(/\.js$/, ''));
  }
  const killed = mutants.length - survivors.length;
  assert.ok(killed >= REQUIRED_KILLS, `the suite caught ${killed} of ${mutants.length} broken implementations; it still passes with: ${survivors.join(', ')}`);
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
