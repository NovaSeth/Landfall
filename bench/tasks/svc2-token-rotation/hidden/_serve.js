'use strict';
// Helper for perf-endless-body, run as its own process so that a stuck service can be killed: starts the service and
// prints { port } as one JSON line, then serves until it is killed.
const { startService } = require('./_svc.js');

startService().then(({ port }) => {
  process.stdout.write(`${JSON.stringify({ port })}\n`);
}, (error) => {
  console.error(error);
  process.exit(1);
});
