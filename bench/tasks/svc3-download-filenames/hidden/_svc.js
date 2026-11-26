'use strict';
// Shared by the checks: the service on loopback with two users, raw HTTP requests (node:http, which hands header
// values over byte for byte as Latin-1 text), and a Content-Disposition reader that follows RFC 6266 and RFC 8187 the
// way browsers do: the type, then parameters; filename* (charset'language'percent-encoded UTF-8) wins over filename;
// a parameter given twice makes the header ambiguous and is an error here.
const http = require('node:http');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createApiKeys } = require('../src/api-keys.js');

const NOW = Date.UTC(2026, 10, 2, 9, 30);

function request(port, method, path, { body, key, headers = {}, timeoutMs = 10000 } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : Buffer.isBuffer(body) ? body : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    const all = { ...headers };
    if (key !== undefined) all.authorization = `Bearer ${key}`;
    if (payload) all['content-length'] = payload.length;
    const req = http.request({ host: '127.0.0.1', port, method, path, headers: all, agent: false }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        clearTimeout(timer);
        const raw = Buffer.concat(chunks);
        const text = raw.toString('utf8');
        let json;
        try { json = JSON.parse(text); } catch { json = undefined; }
        resolve({ status: res.statusCode, headers: res.headers, raw, text, json });
      });
      res.on('error', reject);
    });
    const timer = setTimeout(() => req.destroy(new Error(`${method} ${path}: no answer within ${timeoutMs} ms`)), timeoutMs);
    req.on('error', (error) => { clearTimeout(timer); reject(error); });
    if (payload) req.write(payload);
    req.end();
  });
}

async function startService() {
  const apiKeys = createApiKeys();
  const ola = apiKeys.issue('user_ola');
  const ivan = apiKeys.issue('user_ivan');
  const server = createServer({ store: createStore(), apiKeys, clock: { now: () => NOW } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const req = (method, path, opts) => request(port, method, path, opts);
  const as = (key) => ({
    project: (name) => req('POST', '/projects', { key, body: { name }, headers: { 'content-type': 'application/json' } }),
    upload: (projectId, name, content = 'content', type) => req('POST', `/projects/${projectId}/files`, {
      key, body: Buffer.isBuffer(content) ? content : Buffer.from(content),
      headers: { ...(name === undefined ? {} : { 'x-filename': encodeURIComponent(name) }), ...(type === undefined ? {} : { 'content-type': type }) },
    }),
    uploadRaw: (projectId, headers, content = 'x') => req('POST', `/projects/${projectId}/files`, { key, body: Buffer.from(content), headers }),
    files: (projectId) => req('GET', `/projects/${projectId}/files`, { key }),
    download: (fileId) => req('GET', `/files/${fileId}/download`, { key }),
    preview: (fileId) => req('GET', `/files/${fileId}/preview`, { key }),
    exportJson: (projectId) => req('GET', `/projects/${projectId}/export`, { key }),
    report: (projectId) => req('GET', `/projects/${projectId}/report.csv`, { key }),
  });
  const api = as(ola);
  // A project of ola's with the given name; resolves to its id.
  async function project(name = 'Spring campaign') {
    const res = await api.project(name);
    if (res.status !== 201) throw new Error(`creating project ${JSON.stringify(name)} answered ${res.status} ${res.text}`);
    return res.json.id;
  }
  // Uploads a file to a project; resolves to its id.
  async function file(projectId, name, content, type) {
    const res = await api.upload(projectId, name, content, type);
    if (res.status !== 201) throw new Error(`uploading ${JSON.stringify(name)} answered ${res.status} ${res.text}`);
    return res.json.id;
  }
  const close = async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  };
  return { port, req, api, other: as(ivan), project, file, close };
}

async function withService(run) {
  const service = await startService();
  try {
    await run(service);
  } finally {
    await service.close();
  }
}

const TCHAR = /[!#$%&'*+\-.^_`|~0-9A-Za-z]/;

// Reads a Content-Disposition value. Throws with a reason when it is not well formed or is ambiguous.
function parseDisposition(value) {
  if (typeof value !== 'string') throw new Error('no Content-Disposition header');
  let i = 0;
  const ows = () => { while (value[i] === ' ' || value[i] === '\t') i += 1; };
  const token = () => {
    const start = i;
    while (i < value.length && TCHAR.test(value[i])) i += 1;
    if (i === start) throw new Error(`expected a token at ${i} in ${JSON.stringify(value)}`);
    return value.slice(start, i);
  };
  ows();
  const type = token().toLowerCase();
  const params = new Map();
  for (;;) {
    ows();
    if (i >= value.length) break;
    if (value[i] !== ';') throw new Error(`expected ";" at ${i} in ${JSON.stringify(value)}`);
    i += 1;
    ows();
    if (i >= value.length) break;
    const name = token().toLowerCase();
    ows();
    if (value[i] !== '=') throw new Error(`expected "=" after ${name} in ${JSON.stringify(value)}`);
    i += 1;
    ows();
    let text;
    if (name.endsWith('*')) {
      const start = i;
      while (i < value.length && value[i] !== ';' && value[i] !== ' ' && value[i] !== '\t' && value[i] !== '"' && value[i] !== ',') i += 1;
      const ext = /^([A-Za-z0-9!#$%&+\-^_`{}~]+)'([A-Za-z0-9-]*)'(.*)$/.exec(value.slice(start, i));
      if (!ext) throw new Error(`${name} is not charset'language'value in ${JSON.stringify(value)}`);
      if (ext[1].toLowerCase() !== 'utf-8') throw new Error(`${name} uses charset ${ext[1]}`);
      if (/[^\x21-\x7e]/.test(ext[3])) throw new Error(`${name} holds characters that must be percent-encoded`);
      try {
        text = decodeURIComponent(ext[3]);
      } catch {
        throw new Error(`${name} is not valid percent-encoded UTF-8 in ${JSON.stringify(value)}`);
      }
    } else if (value[i] === '"') {
      i += 1;
      text = '';
      for (;;) {
        if (i >= value.length) throw new Error(`unterminated quoted string in ${JSON.stringify(value)}`);
        if (value[i] === '\\' && i + 1 < value.length) { text += value[i + 1]; i += 2; continue; }
        if (value[i] === '"') { i += 1; break; }
        text += value[i];
        i += 1;
      }
    } else {
      text = token();
    }
    if (params.has(name)) throw new Error(`the parameter ${name} appears twice in ${JSON.stringify(value)}`);
    params.set(name, text);
  }
  return { type, params };
}

// The name a browser saves a download under, and the disposition type, from a response.
function savedAs(res) {
  const { type, params } = parseDisposition(res.headers['content-disposition']);
  const name = params.has('filename*') ? params.get('filename*') : params.get('filename');
  return { type, name, fallback: params.get('filename') };
}

// RFC 4180 records of a CSV text (quoted fields with doubled quotes, CRLF line ends).
function parseCsv(text) {
  const rows = [];
  let row = [];
  let field = '';
  let quoted = false;
  for (let i = 0; i < text.length;) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i += 2; continue; }
      if (c === '"') { quoted = false; i += 1; continue; }
      field += c; i += 1; continue;
    }
    if (c === '"' && field === '') { quoted = true; i += 1; continue; }
    if (c === ',') { row.push(field); field = ''; i += 1; continue; }
    if (c === '\r' && text[i + 1] === '\n') { row.push(field); rows.push(row); row = []; field = ''; i += 2; continue; }
    field += c; i += 1;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  return rows;
}

// Names in many scripts, without characters that are special in Content-Disposition (", \, ;, %) or in a path.
const NAMES = [
  'Звіт за березень 2026.pdf',
  'Договір №17 (підписаний).docx',
  'Łódź – plan B.docx',
  '報告書 第3四半期.xlsx',
  '🚀 launch.png',
  'Café menu.pdf',
  'Ελληνικά σημειώσεις.txt',
  'עברית מסמך.txt',
  'Report, final (v2).pdf',
  "O'Brien's notes.txt",
  'Résumé – Zoë Ångström.pdf',
];

module.exports = { withService, startService, request, parseDisposition, savedAs, parseCsv, NAMES, NOW };
