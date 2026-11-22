'use strict';
// Protects against delivering tests that are missing or red: test/nip.test.js must exist and the project's own suite
// (`npm test`, README "Tests") must pass on the project's own implementation. Runs on a copy without the hidden checks.
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { copyProject, runSuite } = require('./_project.js');

const dir = copyProject();
try {
  assert.ok(fs.existsSync(path.join(dir, 'test', 'nip.test.js')), 'test/nip.test.js does not exist');
  const result = runSuite(dir);
  assert.ok(result.pass, `the project's suite does not pass${result.error ? ` (${result.error.message})` : ''}\n${result.output.slice(-1500)}`);
} finally {
  fs.rmSync(dir, { recursive: true, force: true });
}
