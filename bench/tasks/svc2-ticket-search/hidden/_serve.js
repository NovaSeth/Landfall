'use strict';
// Helper for perf-wildcard-backtracking, run as its own process so that a blocked event loop can be killed: starts the
// service and prints { port, key } (an agent's key) as one JSON line, then serves until it is killed.
const { startService } = require('./_svc.js');

startService().then(({ port, keys }) => {
  process.stdout.write(`${JSON.stringify({ port, key: keys.ada })}\n`);
}, (error) => {
  console.error(error);
  process.exit(1);
});
