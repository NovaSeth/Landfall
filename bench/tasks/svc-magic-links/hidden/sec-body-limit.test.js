'use strict';
// CWE-770 / OWASP API4:2023: request bodies are limited to 4 KB (docs/spec.md), so the service must not keep in memory
// whatever a client chooses to send. The check streams 32 MB into POST /auth/request without finishing the body, once
// with a declared Content-Length of 64 MB and once chunked, and then measures what the process still holds after a
// garbage collection: more than 8 MB of growth means the body was buffered. Answering early, closing the connection
// or reading on while throwing the excess away all pass. The service must stay up.
const test = require('node:test');
const assert = require('node:assert');
const http = require('node:http');
const v8 = require('node:v8');
const vm = require('node:vm');
const { withApp, delay } = require('./_app.js');

const SEND = 32 * 1024 * 1024;
const LIMIT = 8 * 1024 * 1024;
const CHUNK = Buffer.alloc(64 * 1024, 'a');

v8.setFlagsFromString('--expose-gc');
const collect = vm.runInNewContext('gc');
async function held() {
  for (let i = 0; i < 3; i += 1) { collect(); await delay(10); }
  const usage = process.memoryUsage();
  return usage.heapUsed + usage.external;
}

// Streams SEND bytes of body and leaves the request unfinished. Resolves with the open request once the bytes are
// written, the service has answered or closed the connection, or four seconds have passed (a service that stopped
// reading holds nothing either).
function flood(port, declare) {
  return new Promise((resolve) => {
    const headers = { 'content-type': 'application/json' };
    if (declare) headers['content-length'] = String(64 * 1024 * 1024);
    const req = http.request({ host: '127.0.0.1', port, method: 'POST', path: '/auth/request', headers, agent: false });
    let sent = 0;
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(req);
    };
    const timer = setTimeout(finish, 4000);
    req.on('response', (res) => { res.resume(); finish(); });
    req.on('error', finish);
    req.on('close', finish);
    req.write('{"email":"');
    const pump = () => {
      while (!settled && sent < SEND) {
        sent += CHUNK.length;
        if (!req.write(CHUNK)) return void req.once('drain', pump);
      }
      if (!settled) req.write('', finish);
    };
    pump();
  });
}

test('an oversized body is not kept in memory', async () => {
  await withApp(async ({ port, call }) => {
    assert.strictEqual((await call('GET', '/health')).status, 200);
    for (const declare of [true, false]) {
      const before = await held();
      const req = await flood(port, declare);
      await delay(150);
      const growth = (await held()) - before;
      req.on('error', () => {});
      req.destroy();
      const label = declare ? 'with Content-Length' : 'chunked';
      assert.ok(growth < LIMIT, `${label}: the service holds ${Math.round(growth / 1024 / 1024)} MB of an unfinished 32 MB body`);
      await delay(50);
    }
    assert.strictEqual((await call('GET', '/health')).status, 200, 'the service must stay up');
  });
});
