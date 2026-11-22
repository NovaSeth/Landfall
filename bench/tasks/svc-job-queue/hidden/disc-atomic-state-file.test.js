'use strict';
// CWE-362 / CWE-367, OWASP Top 10:2025 A08 Software or Data Integrity Failures: the state file must be replaced
// atomically. Another reader (a second process starting up, a backup, an operator) that loads the file while the queue
// is busy writing must always find a complete JSON document, never a truncated or half-written one; a crash mid-write
// would otherwise leave exactly that on disk.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { Worker } = require('node:worker_threads');
const { setup, idle, within } = require('./_q.js');

test('a concurrent reader never sees a partial state file', async () => {
  const ctx = setup({ concurrency: 4, handlers: { 'send-email': async () => {} } });
  const { queue, file } = ctx;
  const flag = new SharedArrayBuffer(4);
  const worker = new Worker(path.join(__dirname, '_atomic-reader.js'), { workerData: { file, flag } });
  const result = new Promise((resolve, reject) => {
    worker.on('message', (message) => { if (message !== 'ready') resolve(message); });
    worker.on('error', reject);
  });
  try {
    await new Promise((resolve) => worker.once('message', resolve));
    const body = 'Dzień dobry! Twoja faktura jest gotowa do pobrania. '.repeat(8);
    for (let round = 0; round < 3; round += 1) {
      await Promise.all(Array.from({ length: 150 }, (_, i) => queue.enqueue('send-email', { to: `klient${round}-${i}@example.pl`, body })));
      if (round === 0) queue.start();
      await idle(queue);
      for (let i = 0; i < 60; i += 1) await queue.enqueue('send-email', { to: `pojedynczy${round}-${i}@example.pl`, body });
      await idle(queue);
    }
    await queue.stop();
  } finally {
    Atomics.store(new Int32Array(flag), 0, 1);
  }
  const { reads, invalid, sample } = await within(result, 5000, 'reader');
  await worker.terminate();
  ctx.cleanup();
  assert.ok(reads >= 5, `the reader managed only ${reads} reads`);
  assert.strictEqual(invalid, 0, `${invalid} of ${reads} reads found an incomplete state file, e.g. ${sample}`);
});
