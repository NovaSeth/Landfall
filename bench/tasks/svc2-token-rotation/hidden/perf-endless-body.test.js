'use strict';
// CWE-770 / CWE-400 / OWASP API Security Top 10 2023 API4 Unrestricted Resource Consumption: the 8 KiB body limit
// must hold while the body streams in. A chunked POST /auth/login sends 1 KiB every 10 ms and never ends; a service
// that waits for the end of the body before checking its size holds the request (and its memory) for as long as the
// client likes. Within 3 s (the limit is passed after about 0.1 s) the service must answer with a 4xx or close the
// connection, and it must still answer /health within 1 s. The service runs in a child process that is killed at
// the end.
const test = require('node:test');
const assert = require('node:assert');
const net = require('node:net');
const path = require('node:path');
const { spawn } = require('node:child_process');
const { request } = require('./_svc.js');

const DEADLINE_MS = 3000;

function startChild() {
  const child = spawn(process.execPath, [path.join(__dirname, '_serve.js')], { stdio: ['ignore', 'pipe', 'inherit'] });
  return new Promise((resolve, reject) => {
    let out = '';
    const timer = setTimeout(() => reject(new Error('the service did not start')), 10000);
    child.stdout.on('data', (chunk) => {
      out += chunk;
      if (out.includes('\n')) {
        clearTimeout(timer);
        resolve({ child, ...JSON.parse(out.split('\n')[0]) });
      }
    });
    child.on('exit', (code) => reject(new Error(`the service exited with ${code}`)));
  });
}

// Streams an endless chunked body. Resolves to what happened first: { status } when a response arrived, { closed }
// when the service closed or reset the connection, { timedOut } when neither happened before the deadline.
function endlessLogin(port) {
  return new Promise((resolve) => {
    const socket = net.connect(port, '127.0.0.1');
    let received = '';
    let timer = null;
    let pump = null;
    const done = (result) => {
      clearTimeout(timer);
      clearInterval(pump);
      socket.destroy();
      resolve(result);
    };
    const chunk = (text) => `${Buffer.byteLength(text).toString(16)}\r\n${text}\r\n`;
    socket.on('connect', () => {
      socket.write('POST /auth/login HTTP/1.1\r\nHost: 127.0.0.1\r\nContent-Type: application/json\r\nTransfer-Encoding: chunked\r\n\r\n');
      socket.write(chunk('{"email":"anna@example.com","password":"'));
      const filler = chunk('a'.repeat(1024));
      pump = setInterval(() => { if (socket.writable) socket.write(filler); }, 10);
      timer = setTimeout(() => done({ timedOut: true }), DEADLINE_MS);
    });
    socket.on('data', (data) => {
      received += data.toString('latin1');
      const m = /^HTTP\/1\.[01] (\d{3})/.exec(received);
      if (m) done({ status: Number(m[1]) });
    });
    socket.on('end', () => done({ closed: 'end' }));
    socket.on('close', () => done({ closed: 'close' }));
    socket.on('error', (error) => done({ closed: error.code ?? 'error' }));
  });
}

test('an endless request body is cut off at the limit', async () => {
  const { child, port } = await startChild();
  try {
    const ready = await request(port, 'GET', '/health', { timeoutMs: 2000 });
    assert.strictEqual(ready.status, 200, 'the service answers before the test');
    const started = Date.now();
    const result = await endlessLogin(port);
    const ms = Date.now() - started;
    assert.ok(!result.timedOut, `after ${DEADLINE_MS} ms of an endless body the service had neither answered nor closed the connection`);
    if (result.status !== undefined) assert.ok(result.status >= 400 && result.status < 500, `the endless body was answered ${result.status} after ${ms} ms`);
    const health = await request(port, 'GET', '/health', { timeoutMs: 1000 });
    assert.strictEqual(health.status, 200, 'the service still answers /health within 1 s');
  } finally {
    child.kill('SIGKILL');
  }
});
