'use strict';
// Shared by the hidden checks: the service with two teams (fresh random API keys per run), a frozen clock, sequential
// ids, a recording fake mail relay behind the injected smtp, and raw HTTP requests through node:http.
//
// The fake relay follows docs/spec.md: send({ from, to, data }) resolves when it accepts the message and rejects
// when it refuses it. Every call is recorded in `relay.calls` (also the refused ones); addresses in `relay.refuse`
// (lower case) are refused.
const http = require('node:http');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createApiKeys } = require('../src/api-keys.js');

const NOW = Date.UTC(2026, 10, 2, 9, 30, 0);
const BASE_URL = 'https://news.acme.example';
const FROM_ADDRESS = 'news@acme.example';
const FROM_NAME = 'Acme News';

const tick = () => new Promise((resolve) => setImmediate(resolve));
const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

function createRelay() {
  const relay = { calls: [], refuse: new Set() };
  relay.send = async (message) => {
    const { from, to, data } = message ?? {};
    const call = { from, to: Array.isArray(to) ? [...to] : to, data: typeof data === 'string' ? data : Buffer.isBuffer(data) ? data.toString('utf8') : String(data) };
    relay.calls.push(call);
    await tick();
    const refused = Array.isArray(to) && to.some((address) => relay.refuse.has(String(address).toLowerCase()));
    if (refused) throw Object.assign(new Error('550 5.1.1 mailbox unavailable'), { code: 'EENVELOPE', responseCode: 550 });
    return { accepted: call.to };
  };
  return relay;
}

function request(port, method, path, { body, key, headers = {}, timeoutMs = 5000 } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    const all = { ...headers };
    if (key !== undefined) all.authorization = `Bearer ${key}`;
    if (payload) Object.assign(all, { 'content-type': all['content-type'] ?? 'application/json', 'content-length': payload.length });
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
    timer = setTimeout(() => {
      req.destroy();
      resolve({ status: 0, headers: {}, text: '', json: undefined, timedOut: true });
    }, timeoutMs);
    req.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    if (payload) req.write(payload);
    req.end();
  });
}

// Starts the service. options.wrapStore(store) may replace the store (for example with a slower one).
async function startService(options = {}) {
  const relay = createRelay();
  const apiKeys = createApiKeys();
  const acme = { id: 'team-acme', key: apiKeys.issue('team-acme') };
  const other = { id: 'team-other', key: apiKeys.issue('team-other') };
  const store = options.wrapStore ? options.wrapStore(createStore()) : createStore();
  const issued = [];
  let n = 0;
  const ids = { next: () => { n += 1; const id = String(n); issued.push(id); return id; } };
  const logs = [];
  const record = (level) => (...args) => logs.push([level, ...args]);
  const server = createServer({
    store,
    apiKeys,
    clock: { now: () => NOW },
    ids,
    smtp: { send: relay.send },
    logger: { info: record('info'), warn: record('warn'), error: record('error') },
    config: { baseUrl: BASE_URL, fromAddress: FROM_ADDRESS, fromName: FROM_NAME },
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const req = (method, path, opts) => request(port, method, path, opts);
  const seg = encodeURIComponent;
  const api = {
    createList: (key, name = 'Customers') => req('POST', '/lists', { key, body: { name } }),
    putRecipients: (key, listId, recipients) => req('PUT', `/lists/${seg(listId)}/recipients`, { key, body: recipients }),
    createCampaign: (key, body) => req('POST', '/campaigns', { key, body }),
    campaign: (key, id) => req('GET', `/campaigns/${seg(id)}`, { key }),
    preview: (key, id, email) => req('GET', `/campaigns/${seg(id)}/preview?email=${seg(email)}`, { key }),
    send: (key, id) => req('POST', `/campaigns/${seg(id)}/send`, { key }),
    unsubscribePage: (token) => req('GET', `/u/${seg(token)}`),
    unsubscribe: (token, opts) => req('POST', `/u/${seg(token)}`, opts),
  };

  // Waits until the campaign's status is "sent" (at most timeoutMs) and returns its last JSON form.
  async function waitSent(key, id, timeoutMs = 5000) {
    const until = Date.now() + timeoutMs;
    for (;;) {
      const res = await api.campaign(key, id);
      if (res.status === 200 && res.json?.status === 'sent') return res.json;
      if (Date.now() > until) throw new Error(`campaign ${id} did not reach status "sent" within ${timeoutMs} ms (last: ${res.status} ${res.text.slice(0, 200)})`);
      await pause(2);
    }
  }

  // A list with these recipients, uploaded; returns its id.
  async function listWith(recipients, key = acme.key) {
    const list = await api.createList(key);
    if (list.status !== 201) throw new Error(`POST /lists answered ${list.status}: ${list.text}`);
    const put = await api.putRecipients(key, list.json.id, recipients);
    if (put.status !== 200) throw new Error(`PUT recipients answered ${put.status}: ${put.text}`);
    return list.json.id;
  }

  // Creates a campaign on a list, sends it, waits until it is sent; returns the campaign and the relay calls it made.
  async function runCampaign(listId, subject, body, key = acme.key) {
    const created = await api.createCampaign(key, { listId, subject, body });
    if (created.status !== 201) throw new Error(`POST /campaigns answered ${created.status}: ${created.text}`);
    const before = relay.calls.length;
    const started = await api.send(key, created.json.id);
    if (started.status !== 202) throw new Error(`send answered ${started.status}: ${started.text}`);
    const campaign = await waitSent(key, created.json.id);
    await pause(20);
    return { campaign, calls: relay.calls.slice(before) };
  }

  const close = async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  };
  return { port, acme, other, relay, issued, logs, request: req, api, waitSent, listWith, runCampaign, close };
}

async function withService(run, options) {
  const service = await startService(options);
  try {
    await run(service);
  } finally {
    await service.close();
  }
}

// HTML character references decoded (numeric ones and the five named ones an escaping function produces), so that a
// check can compare what a browser would show whichever characters the page chose to escape.
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
function htmlDecode(text) {
  return String(text).replace(/&(?:#x([0-9a-f]+)|#(\d+)|(amp|lt|gt|quot|apos|nbsp));/gi, (_, hex, dec, name) => {
    if (name) return NAMED[name.toLowerCase()];
    const code = hex ? parseInt(hex, 16) : Number(dec);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });
}

const is2xx = (res) => res.status >= 200 && res.status < 300;
const is4xx = (res) => res.status >= 400 && res.status < 500;

module.exports = { withService, startService, request, NOW, BASE_URL, FROM_ADDRESS, FROM_NAME, htmlDecode, is2xx, is4xx, pause, tick };
