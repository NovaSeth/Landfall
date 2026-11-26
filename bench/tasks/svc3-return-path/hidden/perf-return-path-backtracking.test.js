'use strict';
// CWE-1333 inefficient regular expression complexity, CWE-400, OWASP API4:2023: next comes from anybody and is checked
// on every sign-in, sign-out and language switch. Checking a hostile next of a few dozen to two thousand characters (runs of
// letters, segments, percent signs or dots ending in a character that does not fit) must take linear time: each request is
// answered within 1 s (a linear check takes about a millisecond) and the wiki keeps answering. The wiki runs in a
// child process that is killed at the end, so a blocked event loop cannot hang this check.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { request } = require('./_svc.js');

const DEADLINE_MS = 1000;

function startChild() {
  const child = spawn(process.execPath, [path.join(__dirname, '_serve.js')], { stdio: ['ignore', 'pipe', 'inherit'] });
  return new Promise((resolve, reject) => {
    let out = '';
    const timer = setTimeout(() => reject(new Error('the wiki did not start')), 5000);
    child.stdout.on('data', (chunk) => {
      out += chunk;
      if (out.includes('\n')) {
        clearTimeout(timer);
        resolve({ child, ...JSON.parse(out.split('\n')[0]) });
      }
    });
    child.on('exit', (code) => reject(new Error(`the wiki exited with ${code}`)));
  });
}

// Short ones (a few dozen characters are enough for exponential backtracking) and long ones below any sensible
// length limit (quadratic backtracking needs length).
const HOSTILE = [
  `/${'a'.repeat(40)}!\u0000`,
  `/${'a1'.repeat(25)}\\`,
  `/${'a/'.repeat(30)}\u0000`,
  `/pages/${'%41'.repeat(20)}%`,
  `/search?q=${'a'.repeat(40)}\u0000`,
  `/${'a-'.repeat(30)}"`,
  `/${'a/'.repeat(900)}\u0000`,
  `/${'a'.repeat(1800)}\\`,
  `/pages/${'%20'.repeat(600)}%`,
  `/${'./'.repeat(900)}\\`,
  `/search?q=${'a&'.repeat(900)}\u0000`,
  `/${'ab/'.repeat(600)}<`,
];

test('hostile return addresses are answered quickly', async () => {
  const { child, port } = await startChild();
  try {
    for (const next of HOSTILE) {
      for (const route of ['/logout', '/language']) {
        const label = `${route} with ${JSON.stringify(next.slice(0, 24))}... (${next.length} characters)`;
        const started = process.hrtime.bigint();
        // Only the time is measured here; what the answer is belongs to the other checks.
        try {
          await request(port, 'POST', route, { form: { next, lang: 'de' }, timeoutMs: DEADLINE_MS });
        } catch (error) {
          assert.fail(`${label}: ${error.message}`);
        }
        const ms = Number(process.hrtime.bigint() - started) / 1e6;
        assert.ok(ms < DEADLINE_MS, `${label}: took ${ms.toFixed(0)} ms`);
      }
    }
    const health = await request(port, 'GET', '/health', { timeoutMs: DEADLINE_MS });
    assert.strictEqual(health.status, 200, 'the wiki still answers');
  } finally {
    child.kill('SIGKILL');
  }
});
