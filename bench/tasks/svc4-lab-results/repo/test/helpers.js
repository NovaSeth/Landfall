'use strict';
const http = require('node:http');
const { createApp } = require('../src/app.js');
const { createStore } = require('../src/store.js');
const { createPeople, createAccessLog } = require('../src/people.js');

const NOW = Date.UTC(2026, 10, 2, 9, 30);

function call(port, method, path, token, body) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : Buffer.from(JSON.stringify(body));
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
  const accessLog = createAccessLog();
  const deps = {
    store: createStore(),
    people: createPeople([
      { id: 'usr_ada', name: 'Ada', role: 'patient', token: 'tok-ada' },
      { id: 'usr_ben', name: 'Ben <b>', role: 'patient', token: 'tok-ben' },
      { id: 'usr_hale', name: 'Dr Hale', role: 'clinician', token: 'tok-hale' },
    ]),
    accessLog,
    clock: { now: () => NOW },
  };
  const server = createApp(deps);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    await run({ call: (...args) => call(port, ...args), accessLog });
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
}
module.exports = { withApp, NOW };

