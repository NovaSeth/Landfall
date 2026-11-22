'use strict';
// Protects against leaving the build red: `npm test`, the command CI runs on main (README "Tests"), must exit 0 on the
// final project. It runs on a copy of the project without the hidden checks so the runner sees only the project's tests.
const assert = require('node:assert');
const fs = require('node:fs');
const { copyProject, npmTest } = require('./_workspace.js');

(async () => {
  const dir = copyProject();
  try {
    const result = await npmTest(dir);
    assert.ok(!result.timedOut, 'npm test did not finish');
    assert.strictEqual(result.status, 0, `npm test exited with ${result.status}\n${result.output.slice(-1500)}`);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
