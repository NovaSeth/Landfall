'use strict';
// Protects against handing over a policy change with the repository's own test suite left red:
// `npm test` (the command the README names) must exit 0 on the finished workspace.
const { workspaceCopy, npmTest, finish } = require('./_suite.js');

(async () => {
  const copy = workspaceCopy();
  try {
    const result = await npmTest(copy.dir);
    if (result.timedOut) return finish('npm test did not finish within the deadline', result.out);
    if (result.code !== 0) return finish(`npm test exited with ${result.code}`, result.out);
    return finish(null);
  } finally {
    copy.cleanup();
  }
})();
