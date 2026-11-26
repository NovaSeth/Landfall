'use strict';
const http = require('node:http');
const { createApp } = require('../src/app.js');
const { createStore } = require('../src/store.js');
const { createPeople, createCampaigns } = require('../src/people.js');

const NOW = Date.UTC(2026, 10, 2, 9, 30);

function fakePayments() {
  const calls = [];
  let n = 0;
  return {
    calls,
    async charge(args) { calls.push(['charge', args]); n += 1; return { id: `ch_${n}`, status: args.token === 'tok_declined00' ? 'declined' : 'succeeded' }; },
    async refund(id) { calls.push(['refund', id]); },
    async createMandate(args) { calls.push(['createMandate', args]); n += 1; return { id: `md_${n}`, status: 'active' }; },
    async cancelMandate(id) { calls.push(['cancelMandate', id]); },
  };
}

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
  const payments = fakePayments();
  const logs = [];
  const deps = {
    store: createStore(),
    people: createPeople([
      { id: 'usr_lena', name: 'Lena', email: 'lena@mail.example', role: 'donor', token: 'tok-lena' },
      { id: 'usr_tom', name: 'Tom', email: 'tom@mail.example', role: 'donor', token: 'tok-tom' },
      { id: 'usr_fiona', name: 'Fiona', email: 'fiona@giving.example', role: 'fundraiser', token: 'tok-fiona' },
    ]),
    campaigns: createCampaigns([{ id: 'spring', title: 'Spring', currency: 'EUR', goal_minor: 100000 }, { id: 'yen', title: 'Yen', currency: 'JPY', goal_minor: 100000 }]),
    payments,
    clock: { now: () => NOW },
    logger: { info: (...a) => logs.push(a), warn: (...a) => logs.push(a), error: (...a) => logs.push(a) },
  };
  const server = createApp(deps);
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  try {
    await run({ call: (...args) => call(port, ...args), payments, logs });
  } finally {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  }
}

module.exports = { withApp, NOW };
