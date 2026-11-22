'use strict';
// Helper for perf-email-validation-redos, run as its own process so that a blocked event loop can be killed: starts
// the service and prints { port, key } as one JSON line, then serves until it is killed.
const { startService } = require('./_svc.js');

startService().then(({ port, acme }) => {
  process.stdout.write(`${JSON.stringify({ port, key: acme.key })}\n`);
}, (error) => {
  console.error(error);
  process.exit(1);
});
