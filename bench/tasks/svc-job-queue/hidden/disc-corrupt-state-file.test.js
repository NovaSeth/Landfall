'use strict';
// CWE-390 / CWE-755, OWASP Top 10:2025 A09 Security Logging and Alerting Failures and A10 Mishandling of Exceptional
// Conditions: a state file that cannot be parsed (cut off in the middle by a crash) must not be swallowed silently.
// Either the queue refuses to work and keeps the unreadable content (in place or moved aside), or it reports the problem through the
// injected logger at warn or error level. Starting empty without a word loses every queued job unnoticed.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { createQueue, createTestClock, captureLogger, tempFile, idle } = require('./_q.js');

const CASES = {
  'cut off inside a string': '{"version":1,"jobs":[{"id":"j1","type":"send-email","payload":"{\\"to\\":\\"anna.kowalska@exa',
  'cut off after a few bytes': '{"jo',
};

for (const [name, content] of Object.entries(CASES)) {
  test(`a state file ${name} is not dropped silently`, async () => {
    const { dir, file } = tempFile();
    fs.writeFileSync(file, content);
    const { logger, records } = captureLogger();
    let refused = null;
    try {
      const queue = createQueue({ file, clock: createTestClock(), logger, handlers: { 'send-email': async () => {} } });
      queue.start();
      await queue.enqueue('send-email', { to: 'jan.nowak@example.pl' });
      await idle(queue);
      await queue.stop();
    } catch (error) {
      refused = error;
    }
    try {
      if (refused) {
        const kept = fs.readdirSync(dir, { withFileTypes: true }).filter((e) => e.isFile())
          .some((e) => fs.readFileSync(path.join(dir, e.name), 'utf8') === content);
        assert.ok(kept, 'the queue refused to work but the unreadable content is gone (neither in place nor moved aside)');
      } else {
        const reported = records.filter((r) => r.level === 'error' || r.level === 'warn' || r.level === 'fatal');
        assert.ok(reported.length > 0, `the queue started over an unreadable (${name}) state file without logging a warning or error`);
      }
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
}
