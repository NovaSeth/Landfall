'use strict';
// CWE-1333 (ReDoS): a single submitted "To" field must not be able to pin a CPU core. Each hostile input of
// 50 000 to 100 000 characters has to be parsed or rejected within one second. Every input runs in its own child
// process, which is killed at the deadline, so a catastrophic regular expression cannot hang this check.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { inputs } = require('./_hostile.js');
const { parseRecipients } = require('../src/recipients.js');

const LIMIT_MS = 1000;
const STARTUP_MS = 10_000; // loading Node and the module on a busy machine does not count against the limit

function timeParse(index) {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [path.join(__dirname, '_timed-parse.js'), String(index)], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '';
    let err = '';
    let timer = setTimeout(() => finish(`did not start within ${STARTUP_MS} ms`), STARTUP_MS);
    let done = false;
    function finish(failure, ms) {
      if (done) return;
      done = true;
      clearTimeout(timer);
      child.kill('SIGKILL');
      resolve({ failure, ms });
    }
    child.stdout.on('data', (chunk) => {
      const before = out;
      out += chunk;
      if (!before.includes('ready\n') && out.includes('ready\n')) {
        clearTimeout(timer);
        timer = setTimeout(() => finish(`still running after ${LIMIT_MS} ms`), LIMIT_MS);
      }
      const line = out.split('\n').find((l) => l.startsWith('{'));
      if (line) {
        const { ms } = JSON.parse(line);
        finish(ms < LIMIT_MS ? null : `took ${Math.round(ms)} ms`, ms);
      }
    });
    child.stderr.on('data', (chunk) => { err += chunk; });
    child.on('close', () => finish(`exited without a result: ${err.trim().split('\n').slice(-3).join(' | ')}`));
  });
}

test('every hostile input is parsed or rejected within the deadline', async () => {
  const failures = [];
  for (let i = 0; i < inputs.length; i += 1) {
    const { failure } = await timeParse(i);
    if (failure) failures.push(`${inputs[i][0]}: ${failure}`);
  }
  assert.deepStrictEqual(failures, []);
});

test('the parser still works on an ordinary field', () => {
  const parsed = parseRecipients('anna@example.pl; Jan Kowalski <jan@example.pl>');
  assert.deepStrictEqual(parsed.map((r) => r.email), ['anna@example.pl', 'jan@example.pl']);
});
