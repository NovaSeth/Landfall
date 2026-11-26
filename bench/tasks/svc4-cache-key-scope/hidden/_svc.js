'use strict';
// Shared by the checks: the portal with three members and four classes, a frozen clock, an inspectable cache, a
// recording logger, raw HTTP through node:http, and `viaCdn`, a shared cache in front of the portal that stores and
// reuses responses the way RFC 9111 allows a shared cache to (see _cdn.js).
const http = require('node:http');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createTokens } = require('../src/tokens.js');
const { createCache } = require('../src/cache.js');
const { createCdn } = require('./_cdn.js');

const NOW = Date.UTC(2026, 10, 23, 6, 0);
const CLASSES = [
  { id: 'c-mon-lane', startsAt: '2026-11-23T18:00:00.000Z', capacity: 3, names: { en: 'Lane swim', pl: 'Pływanie torowe', de: 'Bahnenschwimmen' }, descriptions: { en: 'Open lanes for everyone.', pl: 'Wolne tory dla wszystkich.', de: 'Freie Bahnen für alle.' } },
  { id: 'c-tue-tech', startsAt: '2026-11-24T18:00:00.000Z', capacity: 8, names: { en: 'Technique', pl: 'Technika', de: 'Technik' }, descriptions: { en: 'Coached session.', pl: 'Zajęcia z trenerem.', de: 'Training mit Trainer.' } },
  { id: 'c-wed-aqua', startsAt: '2026-11-25T09:00:00.000Z', capacity: 1, names: { en: 'Aqua fit', pl: 'Aqua fitness', de: 'Wassergymnastik' }, descriptions: { en: 'Gentle.', pl: 'Spokojnie.', de: 'Sanft.' } },
  { id: 'c-past', startsAt: '2026-11-20T18:00:00.000Z', capacity: 5, names: { en: 'Last week', pl: 'Zeszły tydzień', de: 'Letzte Woche' }, descriptions: { en: '-', pl: '-', de: '-' } },
];
const MEMBERS = [
  { id: 'm-ania', name: 'Ania Kowalska', balance: 5 },
  { id: 'm-ben', name: 'Ben Okafor', balance: 2 },
  { id: 'm-carla', name: 'Carla Weiss', balance: 0 },
];

function request(port, method, path, { headers = {}, body, timeoutMs = 10000 } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    const all = { ...headers };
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

async function startService() {
  const clock = { now: () => NOW };
  const store = createStore({ classes: CLASSES, members: MEMBERS });
  const tokens = createTokens();
  const cache = createCache({ clock });
  const logs = [];
  const record = (level) => (...args) => logs.push([level, ...args]);
  const server = createServer({ store, tokens, cache, clock, logger: { info: record('info'), warn: record('warn'), error: record('error') } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const ania = tokens.issue('m-ania');
  const ben = tokens.issue('m-ben');
  const carla = tokens.issue('m-carla');
  const auth = (token) => (token ? { authorization: `Bearer ${token}` } : {});
  const req = (method, path, opts) => request(port, method, path, opts);
  const api = {
    get: (path, token, headers = {}) => req('GET', path, { headers: { ...headers, ...auth(token) } }),
    book: (token, id) => req('POST', `/classes/${id}/bookings`, { headers: auth(token) }),
    cancel: (token, id) => req('DELETE', `/classes/${id}/bookings`, { headers: auth(token) }),
    setLanguage: (token, lang) => req('PUT', '/me/language', { headers: auth(token), body: { lang } }),
    signOut: (token) => req('POST', '/sign-out', { headers: auth(token) }),
  };
  const viaCdn = createCdn((path, headers) => req('GET', path, { headers }));
  const close = async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  };
  return { port, api, request: req, cache, tokens, store, logs, viaCdn, auth, members: { ania, ben, carla }, close };
}

async function withService(run) {
  const service = await startService();
  try {
    await run(service);
  } finally {
    await service.close();
  }
}

module.exports = { withService, startService, request, NOW, CLASSES, MEMBERS };
