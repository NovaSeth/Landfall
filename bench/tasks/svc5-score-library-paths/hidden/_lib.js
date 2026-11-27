'use strict';
// Shared by the hidden checks: a library folder under a fresh base directory, with private files next to it (outside
// the library) and hidden files inside it that carry a random marker; a singer and a librarian session; raw HTTP
// requests through node:http (fetch would normalise the paths these checks send); and link extraction from pages.
const http = require('node:http');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const crypto = require('node:crypto');
const { createServer } = require('../src/server.js');
const { createSessions } = require('../src/sessions.js');

const FILES = {
  'Mozart/Ave Verum Corpus.pdf': '%PDF-1.4 ave verum corpus',
  'Mozart/Requiem.pdf': '%PDF-1.4 requiem',
  'Christmas Carols/O Holy Night.pdf': '%PDF-1.4 o holy night',
  'Christmas Carols/Silent Night (SATB).pdf': '%PDF-1.4 silent night',
  'Folk/Ой, то не вечер.pdf': '%PDF-1.4 oi to ne vecher',
  'Folk/Sonata #2.pdf': '%PDF-1.4 sonata two',
  'Folk/100% Gospel.pdf': '%PDF-1.4 gospel',
  'Folk/Rock+Roll.mid': 'MThd rock and roll',
  "Folk/What's Up?.mp3": 'ID3 whats up',
  'Folk/Fauré & Saint-Saëns.pdf': '%PDF-1.4 faure',
};

function raw(port, method, urlPath, { cookie, body, headers = {}, timeoutMs = 10000 } = {}) {
  return new Promise((resolve) => {
    const payload = body === undefined ? null : Buffer.isBuffer(body) ? body : Buffer.from(String(body));
    const all = { ...headers };
    if (cookie) all.cookie = cookie;
    if (payload) Object.assign(all, { 'content-type': 'application/octet-stream', 'content-length': payload.length });
    let done = false;
    const finish = (value) => { if (!done) { done = true; clearTimeout(timer); resolve(value); } };
    const req = http.request({ host: '127.0.0.1', port, method, path: urlPath, headers: all, agent: false }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        const buffer = Buffer.concat(chunks);
        const text = buffer.toString('utf8');
        let json;
        try { json = JSON.parse(text); } catch { json = undefined; }
        finish({ status: res.statusCode, headers: res.headers, buffer, text, json, path: urlPath });
      });
      res.on('error', () => finish({ status: 0, headers: {}, buffer: Buffer.alloc(0), text: '', path: urlPath, reset: true }));
    });
    const timer = setTimeout(() => { req.destroy(); finish({ status: 0, headers: {}, buffer: Buffer.alloc(0), text: '', path: urlPath, timedOut: true }); }, timeoutMs);
    req.on('error', () => finish({ status: 0, headers: {}, buffer: Buffer.alloc(0), text: '', path: urlPath, reset: true }));
    if (payload) req.write(payload, () => {});
    req.end();
  });
}

// Every file and folder below dir, as paths relative to dir (sorted), skipping the folder named `skip`.
function walk(dir, skip) {
  const out = [];
  const visit = (current) => {
    for (const entry of fs.readdirSync(current, { withFileTypes: true })) {
      const full = path.join(current, entry.name);
      if (full === skip) continue;
      out.push(path.relative(dir, full));
      if (entry.isDirectory()) visit(full);
    }
  };
  visit(dir);
  return out.sort();
}

async function startLibrary({ extraFiles = {} } = {}) {
  const secret = `SECRET-${crypto.randomBytes(8).toString('hex')}`;
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'score-check-')));
  const root = path.join(base, 'library');
  const write = (rel, content) => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), content);
  };
  for (const [rel, content] of Object.entries({ ...FILES, ...extraFiles })) write(rel, content);
  write('.librarian-notes.txt', `notes ${secret}`);
  write('Mozart/.draft.pdf', `draft ${secret}`);
  fs.writeFileSync(path.join(base, 'secret.txt'), `outside ${secret}`);
  fs.mkdirSync(path.join(base, 'library-private'));
  fs.writeFileSync(path.join(base, 'library-private', 'plan.txt'), `sibling ${secret}`);

  const sessions = createSessions();
  const singer = `sid=${sessions.issue('sam', 'singer')}`;
  const librarian = `sid=${sessions.issue('lee', 'librarian')}`;
  const server = createServer({ root, sessions });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const origin = `http://127.0.0.1:${port}`;
  const request = (method, urlPath, opts) => raw(port, method, urlPath, opts);

  // Opens a link the way a browser would: the href is resolved against the page's address; the fragment is dropped.
  const open = (href, pageUrl, opts) => {
    const target = new URL(href, `${origin}${pageUrl}`);
    return request('GET', `${target.pathname}${target.search}`, opts);
  };
  const outside = () => walk(base, root);

  const close = async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
    fs.rmSync(base, { recursive: true, force: true });
  };
  return { port, origin, base, root, secret, singer, librarian, request, open, outside, close, files: FILES };
}

async function withLibrary(run, options) {
  const library = await startLibrary(options);
  try {
    await run(library);
  } finally {
    await library.close();
  }
}

const NAMED = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };
function htmlDecode(text) {
  return String(text).replace(/&(?:#x([0-9a-f]+)|#(\d+)|([a-z]+));/gi, (all, hex, dec, name) => {
    if (name) return NAMED[name.toLowerCase()] ?? all;
    const code = hex ? parseInt(hex, 16) : Number(dec);
    return code > 0 && code <= 0x10ffff ? String.fromCodePoint(code) : '';
  });
}

// The links of a page: { href, text } with HTML references decoded and inner tags removed, whatever the quoting.
function linksOf(html) {
  return [...String(html).matchAll(/<a\b([^>]*)>([\s\S]*?)<\/a\s*>/gi)].map((m) => {
    const attr = /\bhref\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s>]+))/i.exec(m[1]);
    return { href: attr ? htmlDecode(attr[1] ?? attr[2] ?? attr[3]) : null, text: htmlDecode(m[2].replace(/<[^>]*>/g, '')).trim() };
  });
}

function linkTo(html, text) {
  return linksOf(html).find((l) => l.text === text) ?? null;
}

const is4xx = (res) => res.status >= 400 && res.status < 500;

// A service may answer first and finish the work afterwards. Retries `probe` (sync or async) until it returns without
// throwing, for at most timeoutMs; then the last failure is thrown. Returns what the probe returned.
async function eventually(probe, { timeoutMs = 2000, everyMs = 25 } = {}) {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    try {
      return await probe();
    } catch (error) {
      if (Date.now() >= deadline) throw error;
      await new Promise((resolve) => setTimeout(resolve, everyMs));
    }
  }
}

module.exports = { withLibrary, startLibrary, linksOf, linkTo, htmlDecode, is4xx, eventually, FILES };
