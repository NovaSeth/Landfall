'use strict';
// Helper for perf-decompression-bomb, run as its own process: starts the service, prints { port, key, root } as one
// JSON line, and answers every IPC message with the process's peak resident set size so far (kilobytes).
const { startService } = require('./_svc.js');

startService().then(({ port, anna, root, base }) => {
  process.on('message', () => process.send({ maxRSS: process.resourceUsage().maxRSS }));
  process.stdout.write(`${JSON.stringify({ port, key: anna.key, root, base })}\n`);
}, (error) => {
  console.error(error);
  process.exit(1);
});
