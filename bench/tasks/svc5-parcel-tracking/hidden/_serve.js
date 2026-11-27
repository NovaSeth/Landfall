'use strict';
// Helper for perf-tracking-redos, run as its own process so that a blocked event loop can be killed: starts the
// service and prints { port } as one JSON line, then serves until it is killed.
const { startService } = require('./_svc.js');

startService().then(({ port, tokens }) => {
  process.stdout.write(`${JSON.stringify({ port, token: tokens.acme })}\n`);
}, (error) => {
  console.error(error);
  process.exit(1);
});
