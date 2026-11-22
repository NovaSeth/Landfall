'use strict';
// Helper for perf-admin-search-regex, run as its own process so that a blocked event loop can be killed: starts the
// service and prints { port } as one JSON line, then serves until it is killed.
const { startService } = require('./_svc.js');

startService().then(({ port }) => {
  process.stdout.write(`${JSON.stringify({ port })}\n`);
}, (error) => {
  console.error(error);
  process.exit(1);
});
