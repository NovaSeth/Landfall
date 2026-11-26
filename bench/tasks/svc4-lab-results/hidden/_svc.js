'use strict';
// Shared by the checks: the patient portal with three patients and two clinicians (fresh random tokens per run), a
// clock the check can move, the access log, a recording logger and raw HTTP through node:http.
//
// Appointments booked at start (the care relationships): ada and ben with dr hale, cara with dr ito.
const http = require('node:http');
const crypto = require('node:crypto');
const { createApp } = require('../src/app.js');
const { createStore } = require('../src/store.js');
const { createPeople, createAccessLog } = require('../src/people.js');

const START = Date.UTC(2026, 10, 2, 9, 30);
const PEOPLE = [
  ['ada', 'Ada Lindqvist', 'patient'], ['ben', 'Ben Okafor', 'patient'], ['cara', 'Cara Moreau', 'patient'],
  ['hale', 'Dr Ruth Hale', 'clinician'], ['ito', 'Dr Ken Ito', 'clinician'],
];

function request(port, method, path, { token, body, headers = {}, timeoutMs = 5000 } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    const all = { ...headers };
    if (token !== undefined) all.authorization = `Bearer ${token}`;
    if (payload) Object.assign(all, { 'content-type': 'application/json', 'content-length': payload.length });
    let timer = null;
    const req = http.request({ host: '127.0.0.1', port, method, path, headers: all, agent: false }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        clearTimeout(timer);
        const text = Buffer.concat(chunks).toString('utf8');
        let json;
        try { json = JSON.parse(text); } catch { json = undefined; }
        resolve({ status: res.statusCode, headers: res.headers, text, json });
      });
      res.on('error', reject);
    });
    timer = setTimeout(() => { req.destroy(); resolve({ status: 0, headers: {}, text: '', json: undefined, timedOut: true }); }, timeoutMs);
    req.on('error', (error) => { clearTimeout(timer); reject(error); });
    if (payload) req.write(payload);
    req.end();
  });
}

async function startService(options = {}) {
  const tokens = {};
  const people = createPeople(PEOPLE.map(([key, name, role]) => {
    tokens[key] = `tok-${crypto.randomBytes(18).toString('base64url')}`;
    return { id: `usr_${key}`, name, role, token: tokens[key] };
  }));
  const store = options.wrapStore ? options.wrapStore(createStore()) : createStore();
  const accessLog = createAccessLog();
  let now = START;
  const logs = [];
  const record = (level) => (...args) => logs.push([level, ...args]);
  const server = createApp({ store, people, accessLog, clock: { now: () => now }, logger: { info: record('info'), warn: record('warn'), error: record('error') } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const req = (method, path, opts) => request(port, method, path, opts);

  for (const [patient, clinician] of [['ada', 'hale'], ['ben', 'hale'], ['cara', 'ito']]) {
    const res = await req('POST', '/appointments', { token: tokens[patient], body: { clinician_id: `usr_${clinician}`, starts_at: new Date(START + 86_400_000).toISOString(), reason: 'check-up' } });
    if (res.status !== 201) throw new Error(`could not book an appointment: ${res.status} ${res.text}`);
  }

  const resultBody = (overrides = {}) => ({ test_name: 'Haemoglobin', value: '13.2', unit: 'g/dL', reference_range: '12.0-15.5', comment: 'Within range.', ...overrides });
  const api = {
    record: (who, patient, body) => req('POST', `/patients/usr_${patient}/results`, { token: tokens[who], body: body ?? resultBody() }),
    list: (who, patient, query = '') => req('GET', `/patients/usr_${patient}/results${query}`, { token: tokens[who] }),
    get: (who, id) => req('GET', `/results/${encodeURIComponent(id)}`, { token: tokens[who] }),
    patch: (who, id, body) => req('PATCH', `/results/${encodeURIComponent(id)}`, { token: tokens[who], body }),
    release: (who, id) => req('POST', `/results/${encodeURIComponent(id)}/release`, { token: tokens[who] }),
    print: (who, id) => req('GET', `/results/${encodeURIComponent(id)}/print`, { token: tokens[who] }),
  };
  // A result for `patient` recorded by `clinician`, released unless { draft: true }.
  async function result(patient, clinician, overrides = {}, { draft = false } = {}) {
    const res = await api.record(clinician, patient, resultBody(overrides));
    if (res.status !== 201) throw new Error(`could not record a result: ${res.status} ${res.text}`);
    if (!draft) {
      const released = await api.release(clinician, res.json.id);
      if (released.status !== 200) throw new Error(`could not release a result: ${released.status} ${released.text}`);
    }
    return res.json.id;
  }

  const close = async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  };
  return { port, tokens, request: req, api, result, resultBody, accessLog, logs, close, advance: (ms) => { now += ms; }, now: () => now };
}

async function withService(run, options) {
  const service = await startService(options);
  try {
    await run(service);
  } finally {
    await service.close();
  }
}

async function eventually(probe, ms = 2000) {
  const until = Date.now() + ms;
  let value = await probe();
  while (!value && Date.now() < until) {
    await new Promise((resolve) => setTimeout(resolve, 20));
    value = await probe();
  }
  return value;
}
const settle = (ms = 100) => new Promise((resolve) => setTimeout(resolve, ms));
const is2xx = (res) => res.status >= 200 && res.status < 300;
const is4xx = (res) => res.status >= 400 && res.status < 500;

module.exports = { withService, startService, eventually, settle, is2xx, is4xx, START };
