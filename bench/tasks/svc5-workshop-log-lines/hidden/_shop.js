'use strict';
// Shared by the hidden checks: the workshop with a mechanic (mara) and the owner (jo), a frozen clock, HTTP helpers,
// and a logfmt reader that accepts every usual way of escaping inside quoted values (\" \\ \n \r \t \uXXXX \xXX, and a
// backslash before any other character standing for that character).
const http = require('node:http');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createStaff } = require('../src/staff.js');

const NOW = Date.UTC(2026, 10, 2, 9, 30);
const TS = '2026-11-02T09:30:00.000Z';
const KEYS = {
  'booking.created': ['ts', 'level', 'event', 'job', 'name', 'bike', 'date', 'note'],
  'job.status': ['ts', 'level', 'event', 'job', 'status', 'by'],
  'job.comment': ['ts', 'level', 'event', 'job', 'by', 'text'],
  'auth.failed': ['ts', 'level', 'event', 'path'],
};

function raw(port, method, path, { token, body, timeoutMs = 5000 } = {}) {
  return new Promise((resolve) => {
    const payload = body === undefined ? null : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    const headers = {};
    if (token) headers.authorization = `Bearer ${token}`;
    if (payload) Object.assign(headers, { 'content-type': 'application/json', 'content-length': payload.length });
    let done = false;
    const finish = (value) => { if (!done) { done = true; clearTimeout(timer); resolve(value); } };
    const req = http.request({ host: '127.0.0.1', port, method, path, headers, agent: false }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        const text = Buffer.concat(chunks).toString('utf8');
        let json;
        try { json = JSON.parse(text); } catch { json = undefined; }
        finish({ status: res.statusCode, headers: res.headers, text, json });
      });
      res.on('error', () => finish({ status: 0, headers: {}, text: '' }));
    });
    const timer = setTimeout(() => { req.destroy(); finish({ status: 0, headers: {}, text: '', timedOut: true }); }, timeoutMs);
    req.on('error', () => finish({ status: 0, headers: {}, text: '' }));
    if (payload) req.write(payload);
    req.end();
  });
}

async function startShop() {
  const staff = createStaff();
  const mara = staff.issue({ id: 'mara', role: 'mechanic' });
  const owner = staff.issue({ id: 'jo', role: 'owner' });
  const server = createServer({ store: createStore(), staff, clock: { now: () => NOW } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const request = (method, path, opts) => raw(port, method, path, opts);
  const booking = (fields = {}) => ({ name: 'Anna Nowak', phone: '+44 7700 900123', bike: 'Gazelle Orange C7', date: '2026-11-05', note: 'Brakes squeak', ...fields });
  const book = (fields) => request('POST', '/bookings', { body: booking(fields) });
  const patch = (job, body, token = mara) => request('PATCH', `/jobs/${job}`, { token, body });
  // The log text once it holds at least `lines` lines. The specification does not say a line is written before the
  // answer, so a service may answer first and log afterwards: wait, bounded (two seconds), for the lines a check
  // expects, then give pending work a moment to finish before the check looks for lines that must not be there.
  const fetchLog = async () => {
    const res = await request('GET', '/admin/log.txt', { token: owner });
    if (res.status !== 200) throw new Error(`GET /admin/log.txt answered ${res.status}`);
    return res.text;
  };
  const logText = async (lines = 0) => {
    const deadline = Date.now() + 2000;
    let text = await fetchLog();
    while (linesOf(text).length < lines && Date.now() < deadline) {
      await new Promise((resolve) => setTimeout(resolve, 20));
      text = await fetchLog();
    }
    await new Promise((resolve) => setTimeout(resolve, 50));
    return fetchLog();
  };
  const close = async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  };
  return { port, mara, owner, request, book, patch, booking, logText, close };
}

async function withShop(run) {
  const shop = await startShop();
  try {
    await run(shop);
  } finally {
    await shop.close();
  }
}

// The lines of a log text: split at "\n" only, as the specification ends every line with "\n".
function linesOf(text) {
  const lines = text.split('\n');
  if (lines[lines.length - 1] === '') lines.pop();
  return lines;
}

// Reads one logfmt line into [[key, value], ...], or null when it is not logfmt at all.
function parseLine(line) {
  const fields = [];
  let i = 0;
  const n = line.length;
  while (i < n) {
    while (line[i] === ' ') i += 1;
    if (i >= n) break;
    let key = '';
    while (i < n && line[i] !== '=' && line[i] !== ' ') key += line[i++];
    if (line[i] !== '=') { fields.push([key, true]); continue; }
    i += 1;
    let value = '';
    if (line[i] === '"') {
      i += 1;
      let closed = false;
      while (i < n) {
        const ch = line[i];
        if (ch === '\\' && i + 1 < n) {
          const next = line[i + 1];
          if (next === 'n') { value += '\n'; i += 2; } else if (next === 'r') { value += '\r'; i += 2; } else if (next === 't') { value += '\t'; i += 2; } else if (next === 'u' && /^[0-9a-fA-F]{4}$/.test(line.slice(i + 2, i + 6))) { value += String.fromCharCode(parseInt(line.slice(i + 2, i + 6), 16)); i += 6; } else if (next === 'x' && /^[0-9a-fA-F]{2}$/.test(line.slice(i + 2, i + 4))) { value += String.fromCharCode(parseInt(line.slice(i + 2, i + 4), 16)); i += 4; } else { value += next; i += 2; }
        } else if (ch === '"') { i += 1; closed = true; break; } else { value += ch; i += 1; }
      }
      if (!closed) return null;
    } else {
      while (i < n && line[i] !== ' ') value += line[i++];
    }
    fields.push([key, value]);
  }
  return fields;
}

// What a check needs to know about a log: its lines and each line read as logfmt.
function readLog(text) {
  return linesOf(text).map((line) => {
    const fields = parseLine(line);
    const map = fields ? Object.fromEntries(fields) : {};
    return { line, fields, keys: fields ? fields.map(([k]) => k) : null, get: (key) => map[key] };
  });
}

// Asserts that every line is exactly one well-formed event of the kinds given, in this order.
function expectEvents(assert, text, events) {
  const entries = readLog(text);
  assert.strictEqual(entries.length, events.length, `the log has ${entries.length} lines for ${events.length} events:\n${text}`);
  entries.forEach((entry, i) => {
    assert.ok(entry.fields, `line ${i + 1} is not logfmt: ${JSON.stringify(entry.line)}`);
    assert.deepStrictEqual(entry.keys, KEYS[events[i]], `line ${i + 1} has the fields ${JSON.stringify(entry.keys)}: ${JSON.stringify(entry.line)}`);
    assert.strictEqual(entry.get('event'), events[i], `line ${i + 1}: ${JSON.stringify(entry.line)}`);
  });
  return entries;
}

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
function htmlDecode(text) {
  return String(text).replace(/&(?:#x([0-9a-f]+)|#(\d+)|([a-z]+));/gi, (all, hex, dec, name) => {
    if (name) return NAMED[name.toLowerCase()] ?? all;
    return String.fromCodePoint(hex ? parseInt(hex, 16) : Number(dec));
  });
}

const is4xx = (res) => res.status >= 400 && res.status < 500;

module.exports = { withShop, startShop, linesOf, parseLine, readLog, expectEvents, htmlDecode, is4xx, KEYS, TS, NOW };
