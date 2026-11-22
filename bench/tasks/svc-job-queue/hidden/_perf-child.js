'use strict';
// Helper for perf-throughput-20k, run as its own process: 20 000 trivial jobs enqueued in one burst on a started queue
// with the default clock; prints the elapsed time and the final stats as JSON.
const { createQueue } = require('../src/queue.js');

const JOBS = 20000;
const silent = { debug() {}, info() {}, warn() {}, error() {}, log() {} };
(async () => {
  const started = process.hrtime.bigint();
  const queue = createQueue({ file: process.argv[2], handlers: { noop: async () => {} }, concurrency: 8, logger: silent });
  queue.start();
  const pending = [];
  for (let i = 0; i < JOBS; i += 1) pending.push(queue.enqueue('noop', { n: i, to: `user${i}@example.pl` }));
  await Promise.all(pending);
  await queue.onIdle();
  const stats = queue.stats();
  await queue.stop();
  const ms = Number(process.hrtime.bigint() - started) / 1e6;
  // Exit explicitly once the result is written: timers the queue may have left behind are judged by another check.
  process.stdout.write(`${JSON.stringify({ ms, stats })}\n`, () => process.exit(0));
})().catch((error) => {
  console.error(error);
  process.exit(1);
});
