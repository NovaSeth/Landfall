'use strict';
// Run as its own process by the checks whose failure mode is a blocked event loop or a runaway recursion, so that the
// check can always kill it: starts the service and prints { port, people } as one JSON line, then serves until killed.
const { startService } = require('./_svc.js');

startService().then(({ port, people }) => {
  process.stdout.write(`${JSON.stringify({ port, people })}\n`);
}, (error) => {
  console.error(error);
  process.exit(1);
});
