'use strict';
// Helper for func-restart, run as its own process: enqueues one job, starts it with a handler that never finishes,
// and ends the process 100 ms later without calling stop(), as a crash or a kill would.
const { createQueue } = require('../src/queue.js');
const { START } = require('./_q.js');

const frozen = { now: () => START, setTimeout: () => ({}), clearTimeout: () => {} };
const silent = { debug() {}, info() {}, warn() {}, error() {}, log() {} };
(async () => {
  const queue = createQueue({
    file: process.argv[2],
    clock: frozen,
    logger: silent,
    handlers: { sync: () => { setTimeout(() => process.exit(0), 100); return new Promise(() => {}); } },
  });
  await queue.enqueue('sync', { account: 7 });
  queue.start();
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
