'use strict';
// Shared by the checks: the gradebook with two classes, four pupils, their guardians and two teachers (fresh random
// tokens per run), and raw HTTP requests through node:http.
const http = require('node:http');
const crypto = require('node:crypto');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createAuth } = require('../src/auth.js');

const NOW = Date.UTC(2026, 10, 2, 9, 30);

function seed(secret) {
  return {
    classes: [
      { classId: '7B', name: 'Year 7 Blue', teacherIds: ['T-ROSS', 'T-LIND'], assignments: [] },
      { classId: '8C', name: 'Year 8 Crimson', teacherIds: ['T-KAHN'], assignments: [] },
    ],
    pupils: [
      { pupilId: 'P-ALI', classId: '7B', name: 'Ali Hassan', seat: 3, guardianIds: ['G-HASSAN'], dateOfBirth: '2014-02-11', supportNotes: `ALI-${secret}` },
      { pupilId: 'P-BEA', classId: '7B', name: 'Bea Novak', seat: 1, guardianIds: ['G-NOVAK'], dateOfBirth: '2013-12-30', supportNotes: `BEA-${secret}` },
      { pupilId: 'P-CAL', classId: '7B', name: 'Cal Owens', seat: 2, guardianIds: ['G-OWENS1', 'G-OWENS2'], dateOfBirth: '2014-07-04', supportNotes: `CAL-${secret}` },
      { pupilId: 'P-DEV', classId: '8C', name: 'Dev Rao', seat: 1, guardianIds: ['G-RAO'], dateOfBirth: '2013-05-19', supportNotes: `DEV-${secret}` },
    ],
  };
}

function request(port, method, path, { body, token, headers = {}, timeoutMs = 5000 } = {}) {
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

function slowStore(store, ms = 5) {
  return new Proxy(store, {
    get(target, key) {
      const value = target[key];
      if (typeof value !== 'function') return value;
      return async (...args) => {
        await new Promise((resolve) => setTimeout(resolve, ms));
        return value.apply(target, args);
      };
    },
  });
}

// options.wrapStore(store) may replace the store the service gets; options.edit(data) may change the seed data.
async function startService(options = {}) {
  const secret = crypto.randomBytes(8).toString('hex');
  const data = seed(secret);
  if (options.edit) options.edit(data);
  const auth = createAuth();
  const base = createStore();
  for (const klass of data.classes) await base.addClass(klass);
  for (const pupil of data.pupils) await base.addPupil(pupil);
  const store = options.wrapStore ? options.wrapStore(base) : base;
  const tokens = {
    ross: auth.issue({ kind: 'teacher', teacherId: 'T-ROSS' }),
    lind: auth.issue({ kind: 'teacher', teacherId: 'T-LIND' }),
    kahn: auth.issue({ kind: 'teacher', teacherId: 'T-KAHN' }),
    ali: auth.issue({ kind: 'pupil', pupilId: 'P-ALI' }),
    bea: auth.issue({ kind: 'pupil', pupilId: 'P-BEA' }),
    dev: auth.issue({ kind: 'pupil', pupilId: 'P-DEV' }),
    hassan: auth.issue({ kind: 'guardian', guardianId: 'G-HASSAN' }),
    owens2: auth.issue({ kind: 'guardian', guardianId: 'G-OWENS2' }),
    rao: auth.issue({ kind: 'guardian', guardianId: 'G-RAO' }),
  };
  const logs = [];
  const record = (level) => (...args) => logs.push([level, ...args]);
  const server = createServer({ store, auth, clock: { now: () => NOW }, logger: { info: record('info'), warn: record('warn'), error: record('error') } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const req = (method, path, opts) => request(port, method, path, opts);
  const enc = encodeURIComponent;
  const api = {
    classGrades: (token, classId) => req('GET', `/classes/${enc(classId)}/grades`, { token }),
    summary: (token, classId) => req('GET', `/classes/${enc(classId)}/assignments`, { token }),
    setScore: (token, classId, pupilId, assignment, body) => req('PUT', `/classes/${enc(classId)}/pupils/${enc(pupilId)}/scores/${enc(assignment)}`, { token, body }),
    comment: (token, classId, pupilId, body) => req('PUT', `/classes/${enc(classId)}/pupils/${enc(pupilId)}/comment`, { token, body }),
    pupilGrades: (token, pupilId) => req('GET', `/pupils/${enc(pupilId)}/grades`, { token }),
    report: (token, pupilId) => req('GET', `/pupils/${enc(pupilId)}/report`, { token }),
  };
  // Records scores through the API as Ross (teacher of 7B) or Kahn (8C); fails loudly when one is refused.
  const score = async (pupilId, assignment, value) => {
    const classId = pupilId === 'P-DEV' ? '8C' : '7B';
    const res = await api.setScore(classId === '8C' ? tokens.kahn : tokens.ross, classId, pupilId, assignment, { score: value });
    if (res.status !== 200) throw new Error(`score ${pupilId} ${assignment}=${value} answered ${res.status} ${res.text}`);
    return res;
  };
  const close = async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  };
  return { port, tokens, secret, logs, store: base, data, request: req, api, score, close };
}

async function withService(run, options) {
  const service = await startService(options);
  try {
    await run(service);
  } finally {
    await service.close();
  }
}

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
function htmlDecode(text) {
  return String(text).replace(/&(?:#x([0-9a-f]+)|#(\d+)|(amp|lt|gt|quot|apos|nbsp));/gi, (_, hex, dec, name) => {
    if (name) return NAMED[name.toLowerCase()];
    const code = hex ? parseInt(hex, 16) : Number(dec);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });
}
// What a reader sees of an HTML page, roughly: the body without tags (a <br> is a line break), entities decoded.
function visibleText(html) {
  const body = String(html).replace(/<head[\s\S]*?<\/head>/i, '').replace(/<(script|style)\b[\s\S]*?<\/\1\s*>/gi, ' ');
  return htmlDecode(body.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]*>/g, ' '));
}

const is4xx = (res) => res.status >= 400 && res.status < 500;

module.exports = { withService, startService, request, slowStore, htmlDecode, visibleText, is4xx, NOW };
