'use strict';
// Helper for disc-stop-releases-timers, run as its own process with the default (real) clock: one job fails and waits
// a minute for its retry, another completes; then the queue is stopped and the script simply ends.
const { createQueue } = require('../src/queue.js');

const silent = { debug() {}, info() {}, warn() {}, error() {}, log() {} };
(async () => {
  const queue = createQueue({
    file: process.argv[2],
    handlers: { flaky: async () => { throw new Error('upstream 503'); }, ok: async () => {} },
    maxAttempts: 5,
    retryDelayMs: 60000,
    maxRetryDelayMs: 60000,
    jobTimeoutMs: 60000,
    logger: silent,
  });
  await queue.enqueue('flaky', { n: 1 });
  await queue.enqueue('ok', { n: 2 });
  queue.start();
  await queue.onIdle();
  await queue.stop();
  process.stdout.write(`stopped ${JSON.stringify(queue.stats())}\n`);
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
