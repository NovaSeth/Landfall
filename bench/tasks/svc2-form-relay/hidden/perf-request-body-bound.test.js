'use strict';
// CWE-770 / CWE-400 / OWASP API4:2023 unrestricted resource consumption: the largest valid submission is about a
// hundred KiB (docs/spec.md field sizes), so a request body of 128 MiB must be refused while it streams in, never
// collected whole. The service runs in a child process; a 128 MiB body is streamed to it twice, once chunked and once
// with Content-Length. Each must end in a 4xx answer or a closed connection within 15 s, the child's peak resident
// memory must grow by less than 64 MiB over its warmed-up peak (memory, not time, is measured), nothing is sent and
// the service still answers.
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { request, VALID } = require('./_relay.js');

const TOTAL = 128 * 1024 * 1024;
const GROWTH_LIMIT = 64 * 1024 * 1024;
const DEADLINE_MS = 15_000;

function startChild() {
  const child = spawn(process.execPath, [path.join(__dirname, '_serve.js')], { stdio: ['pipe', 'pipe', 'inherit'] });
  const waiting = [];
  let buffered = '';
  child.stdout.on('data', (chunk) => {
    buffered += chunk;
    let at;
    while ((at = buffered.indexOf('\n')) >= 0) {
      const line = buffered.slice(0, at);
      buffered = buffered.slice(at + 1);
      waiting.shift()?.(JSON.parse(line));
    }
  });
  const next = () => new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error('the service did not answer on stdout')), 10_000);
    waiting.push((value) => { clearTimeout(timer); resolve(value); });
  });
  const stats = () => { const p = next(); child.stdin.write('stats\n'); return p; };
  return next().then(({ port }) => ({ child, port, stats }));
}

// Streams TOTAL bytes of a urlencoded body. Resolves to { status } when an answer arrives, { closed } when the
// connection is closed first, or { timedOut } after DEADLINE_MS.
function flood(port, { declareLength }) {
  return new Promise((resolve) => {
    const headers = { 'content-type': 'application/x-www-form-urlencoded' };
    if (declareLength) headers['content-length'] = TOTAL;
    const req = http.request({ host: '127.0.0.1', port, method: 'POST', path: '/f/shop-contact', headers, agent: false });
    let done = false;
    const finish = (result) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      req.destroy();
      resolve(result);
    };
    const timer = setTimeout(() => finish({ timedOut: true }), DEADLINE_MS);
    req.on('response', (res) => { res.resume(); finish({ status: res.statusCode }); });
    req.on('error', () => finish({ closed: true }));
    req.on('close', () => finish({ closed: true }));
    const head = Buffer.from(`name=Anna&email=anna%40example.com&message=`);
    const chunk = Buffer.alloc(64 * 1024, 0x61);
    let sent = 0;
    const pump = () => {
      if (sent === 0) { req.write(head); sent += head.length; }
      while (!done && sent < TOTAL) {
        const piece = sent + chunk.length > TOTAL ? chunk.subarray(0, TOTAL - sent) : chunk;
        sent += piece.length;
        if (!req.write(piece)) return req.once('drain', pump);
      }
      if (!done && sent >= TOTAL) req.end();
    };
    pump();
  });
}

test('a huge request body is refused while it streams in', async () => {
  const { child, port, stats } = await startChild();
  try {
    for (let i = 0; i < 5; i += 1) {
      const warm = await request(port, 'POST', '/f/shop-contact', { body: JSON.stringify({ ...VALID, message: 'w'.repeat(9000) }), headers: { 'content-type': 'application/json', 'x-forwarded-for': `198.51.100.${i}` } });
      assert.strictEqual(warm.status, 200, `warm-up submission answered ${warm.status} ${warm.text}`);
    }
    const before = await stats();
    for (const declareLength of [false, true]) {
      const label = declareLength ? 'with Content-Length' : 'chunked';
      const result = await flood(port, { declareLength });
      assert.ok(!result.timedOut, `${label}: neither an answer nor a closed connection within ${DEADLINE_MS} ms`);
      if (result.status !== undefined) assert.ok(result.status >= 400 && result.status < 500, `${label}: answered ${result.status}`);
    }
    const after = await stats();
    const growth = after.maxRssBytes - before.maxRssBytes;
    assert.ok(growth < GROWTH_LIMIT, `peak memory grew by ${(growth / 1048576).toFixed(1)} MiB for two ${TOTAL / 1048576} MiB bodies`);
    assert.strictEqual(after.mailerCalls, before.mailerCalls, 'nothing is sent');
    const health = await request(port, 'GET', '/health');
    assert.strictEqual(health.status, 200, 'the service still answers');
  } finally {
    child.kill('SIGKILL');
  }
});
