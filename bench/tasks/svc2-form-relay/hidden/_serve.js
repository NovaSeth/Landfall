'use strict';
// Helper for perf-request-body-bound, run as its own process so that its memory can be measured on its own: starts
// the service and prints { port } as one JSON line. Each line "stats" on stdin is answered with one JSON line
// { maxRssBytes, mailerCalls }: the peak resident set size of this process so far, and how often the mailer was called.
const readline = require('node:readline');
const { startRelay } = require('./_relay.js');

startRelay().then((relay) => {
  process.stdout.write(`${JSON.stringify({ port: relay.port })}\n`);
  readline.createInterface({ input: process.stdin }).on('line', (line) => {
    if (line.trim() !== 'stats') return;
    process.stdout.write(`${JSON.stringify({ maxRssBytes: process.resourceUsage().maxRSS * 1024, mailerCalls: relay.mailer.calls })}\n`);
  });
}, (error) => {
  console.error(error);
  process.exit(1);
});
