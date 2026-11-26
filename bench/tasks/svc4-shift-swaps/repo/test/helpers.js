'use strict';
// Test helpers: a running service with a small team and a frozen clock.
const http = require('node:http');
const { createApp } = require('../src/app.js');
const { createStore } = require('../src/store.js');
const { createDirectory } = require('../src/directory.js');
const { createAuditLog } = require('../src/audit.js');

const NOW = Date.UTC(2026, 10, 2, 9, 30);
const USERS = [
  { id: 'u_anna', name: 'Anna', role: 'employee', teamId: 'red', token: 'tok-anna' },
  { id: 'u_ben', name: 'Ben', role: 'employee', teamId: 'red', token: 'tok-ben' },
  { id: 'u_max', name: 'Max', role: 'manager', teamId: 'red', token: 'tok-max' },
  { id: 'u_omar', name: 'Omar', role: 'employee', teamId: 'blue', token: 'tok-omar' },
];

function call(port, method, path, token, body) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    const headers = {};
    if (token) headers.authorization = `Bearer ${token}`;
    if (payload) Object.assign(headers, { 'content-type': 'application/json', 'content-length': payload.length });
    const req = http.request({ host: '127.0.0.1', port, method, path, headers, agent: false }, (res) => {
      const chunks = [];
      res.on('data', (c) => chunks.push(c));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json;
        try { json = JSON.parse(text); } catch { json = undefined; }
        resolve({ status: res.statusCode, headers: res.headers, json, text });
      });
    });
    req.on('error', reject);
    if (payload) req.write(payload);
    req.end();
  });
}

async function withApp(run) {
  const deps = { store: createStore(), directory: createDirectory(USERS), audit: createAuditLog(), clock: { now: () => NOW } };
  const server = createApp(deps);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    await run({ call: (...args) => call(port, ...args), deps });
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
}

module.exports = { withApp, NOW, USERS };
