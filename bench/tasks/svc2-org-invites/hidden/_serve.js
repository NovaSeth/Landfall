'use strict';
// Helper for perf-email-backtracking, run as its own process so that a blocked event loop can be killed: starts the
// service with an organization and prints { port, key, org } as one JSON line, then serves until it is killed.
const { startService } = require('./_svc.js');

startService().then(async ({ port, user, newOrg }) => {
  const ana = user('ana@example.com');
  const org = await newOrg(ana, 'Acme');
  process.stdout.write(`${JSON.stringify({ port, key: ana.key, org })}\n`);
}, (error) => {
  console.error(error);
  process.exit(1);
});
