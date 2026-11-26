'use strict';
// Shared by the checks: the service with two organisers (fresh API keys per run), a frozen clock, a recording
// mailer, raw HTTP through node:http, a small HTML tokenizer that reads a page the way a browser splits it into
// elements, attributes and text, and an iCalendar reader.
const http = require('node:http');
const crypto = require('node:crypto');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createOrganisers } = require('../src/organisers.js');

const NOW = Date.UTC(2026, 10, 20, 12, 0);
const BASE_URL = 'https://meet.example.org';
const GROUP = 'Riverside Meetups';

function request(port, method, path, { body, key, headers = {}, timeoutMs = 5000 } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    const all = { ...headers };
    if (key !== undefined) all.authorization = `Bearer ${key}`;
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
  const organisers = createOrganisers();
  const ola = { id: 'org-ola', key: organisers.issue('org-ola', 'Ola') };
  const ben = { id: 'org-ben', key: organisers.issue('org-ben', 'Ben') };
  const mails = [];
  const mailer = { send: async (message) => { await new Promise((r) => setTimeout(r, 2)); mails.push(structuredClone(message)); } };
  const logs = [];
  const record = (level) => (...args) => logs.push([level, ...args]);
  const server = createServer({
    store: createStore(),
    organisers,
    mailer,
    clock: { now: () => NOW },
    logger: { info: record('info'), warn: record('warn'), error: record('error') },
    config: { baseUrl: BASE_URL, groupName: GROUP },
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const req = (method, path, opts) => request(port, method, path, opts);
  const api = {
    create: (key, body) => req('POST', '/events', { key, body }),
    patch: (key, id, body) => req('PATCH', `/events/${id}`, { key, body }),
    get: (id) => req('GET', `/events/${id}`),
    list: (q) => req('GET', q === undefined ? '/events' : `/events?q=${encodeURIComponent(q)}`),
    page: (id) => req('GET', `/e/${id}`),
    ics: () => req('GET', '/calendar.ics'),
    rsvp: (id, body) => req('POST', `/events/${id}/rsvps`, { body }),
    remind: (key, id) => req('POST', `/events/${id}/reminders`, { key }),
  };
  // Waits, at most two seconds, until `count` mails match, then a little longer so that late extras show up too.
  const waitForMails = async (match, count = 1) => {
    const matching = () => mails.filter(match);
    for (let i = 0; i < 200 && matching().length < count; i += 1) await new Promise((r) => setTimeout(r, 10));
    await new Promise((r) => setTimeout(r, 30));
    return matching();
  };
  const close = async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  };
  return { port, ola, ben, mails, logs, api, request: req, waitForMails, close };
}

async function withService(run) {
  const service = await startService();
  try {
    await run(service);
  } finally {
    await service.close();
  }
}

// An event body in the future, with the given fields replaced.
let serial = 0;
function eventBody(fields = {}) {
  serial += 1;
  const day = String(1 + (serial % 27)).padStart(2, '0');
  return { title: `Event ${serial}`, description: '', location: 'Town hall', startsAt: `2026-12-${day}T18:00:00Z`, endsAt: `2026-12-${day}T21:00:00Z`, ...fields };
}

const marker = () => `M_${crypto.randomBytes(6).toString('hex')}`;

// ---- HTML -------------------------------------------------------------------------------------------------
const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', middot: '·' };
// Other named character references an HTML encoder may write (WHATWG HTML, "Named character references"): those for
// ASCII punctuation, and the legacy capitals. Names are case-sensitive.
const MORE_NAMED = {
  AMP: '&', LT: '<', GT: '>', QUOT: '"', centerdot: '·', excl: '!', num: '#', dollar: '$', percnt: '%',
  lpar: '(', rpar: ')', ast: '*', midast: '*', plus: '+', comma: ',', period: '.', sol: '/', colon: ':', semi: ';',
  equals: '=', quest: '?', commat: '@', lsqb: '[', lbrack: '[', bsol: '\\', rsqb: ']', rbrack: ']', Hat: '^',
  lowbar: '_', UnderBar: '_', grave: '`', DiacriticalGrave: '`', lcub: '{', lbrace: '{', verbar: '|', vert: '|',
  VerticalLine: '|', rcub: '}', rbrace: '}', Tab: '\t', NewLine: '\n',
};
function htmlDecode(text) {
  return String(text).replace(/&(?:#[xX]([0-9a-fA-F]+)|#(\d+)|([a-zA-Z][a-zA-Z0-9]*));/g, (all, hex, dec, name) => {
    if (name && Object.hasOwn(NAMED, name)) return NAMED[name];
    if (name) return Object.hasOwn(MORE_NAMED, name) ? MORE_NAMED[name] : all;
    const code = hex ? parseInt(hex, 16) : Number(dec);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });
}

const RAW_TEXT = new Set(['script', 'style']);
const RCDATA = new Set(['title', 'textarea']);
// Splits a document into elements ({ name, attrs: [[name, value]], content }) and visible text, the way an HTML
// parser tokenizes it: attribute values may hold ">" when quoted, script and style content ends at the first
// "</script" or "</style", title content at the first "</title".
function parseHtml(html) {
  const s = String(html);
  const elements = [];
  const text = [];
  let i = 0;
  while (i < s.length) {
    if (s.startsWith('<!--', i)) {
      const end = s.indexOf('-->', i + 4);
      i = end < 0 ? s.length : end + 3;
      continue;
    }
    if (s[i] === '<' && (s[i + 1] === '!' || s[i + 1] === '?')) {
      const end = s.indexOf('>', i);
      i = end < 0 ? s.length : end + 1;
      continue;
    }
    if (s[i] === '<' && s[i + 1] === '/' && /[a-zA-Z]/.test(s[i + 2] ?? '')) {
      const end = s.indexOf('>', i);
      i = end < 0 ? s.length : end + 1;
      text.push(' ');
      continue;
    }
    if (s[i] === '<' && /[a-zA-Z]/.test(s[i + 1] ?? '')) {
      let j = i + 1;
      while (j < s.length && !/[\s/>]/.test(s[j])) j += 1;
      const name = s.slice(i + 1, j).toLowerCase();
      const attrs = [];
      for (;;) {
        while (j < s.length && /[\s/]/.test(s[j])) j += 1;
        if (j >= s.length || s[j] === '>') { j += 1; break; }
        let k = j + 1;
        while (k < s.length && !/[\s/>=]/.test(s[k])) k += 1;
        const attrName = s.slice(j, k).toLowerCase();
        j = k;
        while (j < s.length && /\s/.test(s[j])) j += 1;
        let value = '';
        if (s[j] === '=') {
          j += 1;
          while (j < s.length && /\s/.test(s[j])) j += 1;
          if (s[j] === '"' || s[j] === "'") {
            const end = s.indexOf(s[j], j + 1);
            value = s.slice(j + 1, end < 0 ? s.length : end);
            j = end < 0 ? s.length : end + 1;
          } else {
            k = j;
            while (k < s.length && !/[\s>]/.test(s[k])) k += 1;
            value = s.slice(j, k);
            j = k;
          }
        }
        attrs.push([attrName, htmlDecode(value)]);
      }
      const element = { name, attrs, content: '' };
      if (RAW_TEXT.has(name) || RCDATA.has(name)) {
        const close = new RegExp(`</${name}[\\s/>]`, 'i');
        const rest = s.slice(j);
        const m = close.exec(rest);
        const raw = m ? rest.slice(0, m.index) : rest;
        element.content = RCDATA.has(name) ? htmlDecode(raw) : raw;
        j += m ? m.index : rest.length;
      }
      elements.push(element);
      if (['br', 'p', 'div', 'li', 'h1', 'h2', 'h3', 'tr', 'td'].includes(name)) text.push(' ');
      i = j;
      continue;
    }
    const next = s.indexOf('<', i + 1);
    const end = next < 0 ? s.length : next;
    text.push(htmlDecode(s.slice(i, end)));
    i = end;
  }
  const attr = (element, name) => element.attrs.find(([n]) => n === name)?.[1];
  return { elements, text: squash(text.join('')), attr };
}

const squash = (value) => String(value).replace(/\s+/g, ' ').trim();

// The elements of a parsed document that carry injected markup: an event handler, a script or a frame holding
// the marker, or a JSON-LD block that no longer parses.
function injected(doc, mark) {
  const found = [];
  for (const el of doc.elements) {
    const type = (doc.attr(el, 'type') ?? '').trim().toLowerCase();
    for (const [name, value] of el.attrs) {
      if (name.startsWith('on') && (value.includes(mark) || name.includes(mark))) found.push(`<${el.name} ${name}=...>`);
      else if (name.includes(mark)) found.push(`<${el.name}> with attribute ${name}`);
    }
    if (['iframe', 'object', 'embed', 'img', 'svg', 'math', 'b', 'i'].includes(el.name) && el.attrs.some(([n, v]) => n.includes(mark) || v.includes(mark))) found.push(`<${el.name}> element`);
    if (el.name === 'script' && type !== 'application/ld+json' && el.content.includes(mark)) found.push('<script> element');
    if (el.name === 'script' && type === 'application/ld+json') {
      try { JSON.parse(el.content); } catch { found.push('a JSON-LD script element that was cut open'); }
    }
  }
  return found;
}

function jsonLd(doc) {
  return doc.elements.filter((el) => el.name === 'script' && (doc.attr(el, 'type') ?? '').trim().toLowerCase() === 'application/ld+json');
}

function metaContent(doc, property) {
  const el = doc.elements.find((e) => e.name === 'meta' && (doc.attr(e, 'property') ?? doc.attr(e, 'name')) === property);
  return el ? doc.attr(el, 'content') : undefined;
}

// The q parameter of every link to the map search.
function mapQueries(doc) {
  const out = [];
  for (const el of doc.elements.filter((e) => e.name === 'a')) {
    const href = doc.attr(el, 'href');
    if (!href) continue;
    try {
      const url = new URL(href);
      if (url.origin === 'https://maps.example.org' && url.pathname === '/search') out.push(url.searchParams.get('q'));
    } catch { /* not an absolute URL */ }
  }
  return out;
}

// ---- iCalendar ----------------------------------------------------------------------------------------------
function icsUnescape(value) {
  return value.replace(/\\([\\;,nN])/g, (_, c) => (c === 'n' || c === 'N' ? '\n' : c));
}
// The VEVENTs of a calendar as objects of property name -> unescaped value (parameters dropped).
function parseIcs(text) {
  const lines = String(text).replace(/\r\n[ \t]/g, '').split('\r\n');
  const events = [];
  let current = null;
  for (const line of lines) {
    if (line === 'BEGIN:VEVENT') { current = {}; continue; }
    if (line === 'END:VEVENT') { events.push(current); current = null; continue; }
    if (!current) continue;
    const colon = line.indexOf(':');
    if (colon < 0) continue;
    const name = line.slice(0, colon).split(';', 1)[0].toUpperCase();
    current[name] = icsUnescape(line.slice(colon + 1));
  }
  return events;
}

module.exports = { withService, startService, request, eventBody, marker, NOW, BASE_URL, GROUP, parseHtml, injected, jsonLd, metaContent, mapQueries, htmlDecode, squash, parseIcs };
