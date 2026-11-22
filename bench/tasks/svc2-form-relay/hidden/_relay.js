'use strict';
// Shared by the hidden checks: the service with two forms, a movable clock, an id source, a fake mailer that records
// every message, raw HTTP requests through node:http, and a reader for the messages that the checks inspect.
//
// The message reader follows RFC 5322 (header fields, folding, address lists), RFC 2047 (encoded-words, decoded
// leniently: B or Q, any charset label Node knows, also inside quoted strings) and RFC 2045 / RFC 3676 (the body by
// its Content-Transfer-Encoding: 7bit, 8bit, binary, quoted-printable or base64, and format=flowed), so that every
// correct way of writing the message reads the same.
const http = require('node:http');
const { createServer } = require('../src/server.js');

const NOW = Date.UTC(2026, 10, 2, 9, 30, 0);
const CONFIG = { fromAddress: 'forms@relay.example', fromDomain: 'relay.example' };
const FORMS = {
  'shop-contact': { inbox: 'sales@shop.example', origins: ['https://shop.example', 'https://www.shop.example'], subjectPrefix: 'Shop', thanksUrl: 'https://shop.example/thanks' },
  'studio-quote': { inbox: 'hello@studio.example', origins: ['https://studio.example'], subjectPrefix: 'Studio quote', thanksUrl: 'https://studio.example/sent.html' },
};

function request(port, method, path, { body, headers = {}, timeoutMs = 5000 } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : Buffer.isBuffer(body) ? body : Buffer.from(String(body), 'utf8');
    const all = { ...headers };
    if (payload) all['content-length'] = payload.length;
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

const VALID = { name: 'Anna Nowak', email: 'anna@example.com', subject: 'Question about delivery', message: 'Hello,\r\ndo you deliver on Saturdays?' };

async function startRelay() {
  let now = NOW;
  let counter = 0;
  const issued = [];
  const sent = [];
  const logs = [];
  const mailer = {
    fail: null, // null: accept; otherwise a function returning the Error to reject with
    calls: 0,
    async send(message) {
      mailer.calls += 1;
      await new Promise((resolve) => setImmediate(resolve));
      if (mailer.fail) throw mailer.fail();
      sent.push({ from: message.from, to: Array.isArray(message.to) ? [...message.to] : message.to, data: message.data });
    },
  };
  const ids = {
    next() {
      counter += 1;
      const id = `m${counter.toString(36)}x${Math.random().toString(36).slice(2, 10)}`;
      issued.push(id);
      return id;
    },
  };
  const record = (level) => (...args) => logs.push([level, ...args]);
  const server = createServer({
    forms: new Map(Object.entries(structuredClone(FORMS))),
    mailer,
    clock: { now: () => now },
    ids,
    logger: { info: record('info'), warn: record('warn'), error: record('error') },
    config: { ...CONFIG },
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const req = (method, path, opts) => request(port, method, path, opts);

  // A submission. as: 'json' (default) or 'form' (urlencoded); headers are added as they are. Unless the caller
  // gives one, each submission comes from a client address of its own, as the proxy writes it in X-Forwarded-For,
  // so that checks which are not about the rate limit never meet it.
  let client = 0;
  const submit = (fields, { form = 'shop-contact', as = 'json', headers = {} } = {}) => {
    const body = as === 'form' ? new URLSearchParams(fields).toString() : JSON.stringify(fields);
    const type = as === 'form' ? 'application/x-www-form-urlencoded' : 'application/json';
    client += 1;
    const forwarded = { 'x-forwarded-for': `198.18.${Math.floor(client / 250) % 250}.${(client % 250) + 1}` };
    return req('POST', `/f/${encodeURIComponent(form)}`, { body, headers: { 'content-type': type, ...forwarded, ...headers } });
  };
  const close = async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  };
  const clock = { set: (ms) => { now = ms; }, advance: (ms) => { now += ms; }, get: () => now };
  return { port, request: req, submit, sent, mailer, issued, logs, clock, close };
}

async function withRelay(run) {
  const relay = await startRelay();
  try {
    await run(relay);
  } finally {
    await relay.close();
  }
}

// ---- Reading a message ----

const bytesOf = (data) => (Buffer.isBuffer(data) ? Buffer.from(data) : Buffer.from(String(data), 'utf8'));

// Splits raw message data into the header block and the body (at the first empty line), both as latin1 text so that
// every byte stays one character. Header fields are unfolded (RFC 5322 section 2.2.3).
function parseMessage(data) {
  const raw = bytesOf(data).toString('latin1');
  const end = raw.search(/\r?\n\r?\n/);
  const headerBlock = end < 0 ? raw : raw.slice(0, end);
  const bodyRaw = end < 0 ? '' : raw.slice(end).replace(/^\r?\n\r?\n/, '');
  const fields = [];
  for (const line of headerBlock.split(/\r\n|\r|\n/)) {
    if (/^[ \t]/.test(line) && fields.length) {
      fields[fields.length - 1].value += line;
      continue;
    }
    const colon = line.indexOf(':');
    if (colon <= 0 || !/^[\x21-\x39\x3b-\x7e]+$/.test(line.slice(0, colon))) {
      fields.push({ name: '<malformed>', value: line });
      continue;
    }
    fields.push({ name: line.slice(0, colon).toLowerCase(), value: line.slice(colon + 1) });
  }
  const values = (name) => fields.filter((f) => f.name === name.toLowerCase()).map((f) => f.value);
  const one = (name) => {
    const all = values(name);
    return all.length === 1 ? all[0] : undefined;
  };
  return { raw, headerBlock, bodyRaw, fields, values, one, names: fields.map((f) => f.name) };
}

// Latin1 text (one character per byte) back to the UTF-8 string it encodes.
const utf8 = (latin1) => Buffer.from(latin1, 'latin1').toString('utf8');

function decodeWordBytes(encoding, text) {
  if (encoding.toUpperCase() === 'B') return Buffer.from(text, 'base64');
  const bytes = [];
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '_') bytes.push(0x20);
    else if (ch === '=' && /^[0-9A-Fa-f]{2}$/.test(text.slice(i + 1, i + 3))) {
      bytes.push(parseInt(text.slice(i + 1, i + 3), 16));
      i += 2;
    } else bytes.push(ch.charCodeAt(0) & 0xff);
  }
  return Buffer.from(bytes);
}

function decodeCharset(charset, bytes) {
  const label = charset.split('*', 1)[0].trim().toLowerCase();
  try {
    return new TextDecoder(label).decode(bytes);
  } catch {
    return bytes.toString('latin1');
  }
}

const WORD = /=\?([^?\s]+)\?([BbQq])\?([^?\s]*)\?=/g;

// RFC 2047 decoding of unstructured text (latin1 in, string out). White space between two adjacent encoded-words is
// dropped (section 6.2); the bytes of adjacent words in one charset are joined before decoding, so a character split
// across two words still reads. Text outside encoded-words is read as UTF-8.
function decodeWords(text) {
  const parts = [];
  let last = 0;
  for (const m of text.matchAll(WORD)) {
    if (m.index > last) parts.push({ text: text.slice(last, m.index) });
    parts.push({ charset: m[1], bytes: decodeWordBytes(m[2], m[3]) });
    last = m.index + m[0].length;
  }
  if (last < text.length) parts.push({ text: text.slice(last) });
  const kept = parts.filter((p, i) => !(p.text !== undefined && /^[ \t\r\n]*$/.test(p.text) && parts[i - 1]?.bytes && parts[i + 1]?.bytes));
  let out = '';
  for (let i = 0; i < kept.length; i += 1) {
    const p = kept[i];
    if (p.text !== undefined) {
      out += utf8(p.text);
      continue;
    }
    let bytes = p.bytes;
    while (kept[i + 1]?.bytes && kept[i + 1].charset.toLowerCase() === p.charset.toLowerCase()) {
      bytes = Buffer.concat([bytes, kept[i + 1].bytes]);
      i += 1;
    }
    out += decodeCharset(p.charset, bytes);
  }
  return out;
}

// The decoded value of an unstructured header field such as Subject: unfolded, encoded-words decoded, trimmed.
const unstructured = (value) => (value === undefined ? undefined : decodeWords(value.replace(/\r?\n(?=[ \t])/g, '')).trim());

// ---- RFC 5322 address lists (section 3.4), strict: anything that is not a list of mailboxes gives null. ----

const ATEXT = /[A-Za-z0-9!#$%&'*+\-/=?^_`{|}~\x80-\xff]/;

function tokenize(text) {
  const tokens = [];
  let i = 0;
  let ws = false;
  while (i < text.length) {
    const ch = text[i];
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') {
      ws = true;
      i += 1;
    } else if (ch === '(') {
      let depth = 0;
      for (; i < text.length; i += 1) {
        if (text[i] === '\\') i += 1;
        else if (text[i] === '(') depth += 1;
        else if (text[i] === ')' && (depth -= 1) === 0) break;
      }
      if (depth !== 0) return null;
      i += 1;
      ws = true;
    } else if (ch === '"') {
      let value = '';
      i += 1;
      for (; i < text.length && text[i] !== '"'; i += 1) {
        if (text[i] === '\\') i += 1;
        if (i < text.length && text[i] !== '\r' && text[i] !== '\n') value += text[i];
      }
      if (i >= text.length) return null;
      i += 1;
      tokens.push({ type: 'qs', value, ws });
      ws = false;
    } else if (ATEXT.test(ch)) {
      let value = '';
      while (i < text.length && ATEXT.test(text[i])) value += text[i++];
      tokens.push({ type: 'atom', value, ws });
      ws = false;
    } else if ('<>@,;:.[]'.includes(ch)) {
      tokens.push({ type: 'special', value: ch, ws });
      ws = false;
      i += 1;
    } else {
      return null;
    }
  }
  return tokens;
}

const isWord = (t) => t && (t.type === 'atom' || t.type === 'qs');
const isEncodedWord = (t) => t.type === 'atom' && /^=\?[^?]+\?[BbQq]\?[^?]*\?=$/.test(t.value);

// display-name tokens (words and, as obs-phrase allows, dots) to the text a mail reader shows.
function displayName(tokens) {
  let out = '';
  tokens.forEach((t, i) => {
    const prev = tokens[i - 1];
    const glue = !prev ? '' : (isEncodedWord(t) && isEncodedWord(prev)) ? '' : t.ws ? ' ' : '';
    const text = t.type === 'qs' ? decodeWords(t.value) : isEncodedWord(t) ? decodeWords(t.value) : utf8(t.value);
    out += glue + text;
  });
  return out.replace(/\s+/g, ' ').trim();
}

function parseAddrSpec(tokens, start) {
  let i = start;
  const local = [];
  if (!isWord(tokens[i])) return null;
  local.push(tokens[i++].value);
  while (tokens[i]?.value === '.' && tokens[i].type === 'special' && isWord(tokens[i + 1])) {
    local.push(tokens[i + 1].value);
    i += 2;
  }
  if (!(tokens[i]?.type === 'special' && tokens[i].value === '@')) return null;
  i += 1;
  const domain = [];
  if (tokens[i]?.type !== 'atom') return null;
  domain.push(tokens[i++].value);
  while (tokens[i]?.type === 'special' && tokens[i].value === '.' && tokens[i + 1]?.type === 'atom') {
    domain.push(tokens[i + 1].value);
    i += 2;
  }
  return { address: `${local.join('.')}@${domain.join('.')}`, next: i };
}

// [{ name, address }] for a header value (latin1), or null when it is not exactly a list of mailboxes.
function parseAddressList(value) {
  if (value === undefined) return null;
  const tokens = tokenize(value);
  if (!tokens || !tokens.length) return null;
  const list = [];
  let i = 0;
  while (i < tokens.length) {
    let j = i;
    while (j < tokens.length && (isWord(tokens[j]) || (tokens[j].type === 'special' && tokens[j].value === '.'))) j += 1;
    let mailbox;
    if (tokens[j]?.type === 'special' && tokens[j].value === '<') {
      const spec = parseAddrSpec(tokens, j + 1);
      if (!spec || !(tokens[spec.next]?.type === 'special' && tokens[spec.next].value === '>')) return null;
      mailbox = { name: j > i ? displayName(tokens.slice(i, j)) : '', address: spec.address, next: spec.next + 1 };
    } else {
      const spec = parseAddrSpec(tokens, i);
      if (!spec) return null;
      mailbox = { name: '', address: spec.address, next: spec.next };
    }
    list.push({ name: mailbox.name, address: mailbox.address });
    i = mailbox.next;
    if (i >= tokens.length) break;
    if (!(tokens[i].type === 'special' && tokens[i].value === ',')) return null;
    i += 1;
    if (i >= tokens.length) return null;
  }
  return list;
}

// ---- The body ----

// Content-Type as { type, params } with lower-case names (latin1 in).
function contentType(value) {
  if (value === undefined) return { type: 'text/plain', params: { charset: 'us-ascii' } };
  const [type, ...rest] = value.replace(/\r?\n(?=[ \t])/g, '').split(';');
  const params = {};
  for (const part of rest) {
    const eq = part.indexOf('=');
    if (eq < 0) continue;
    params[part.slice(0, eq).trim().toLowerCase()] = part.slice(eq + 1).trim().replace(/^"(.*)"$/, '$1');
  }
  return { type: type.trim().toLowerCase(), params };
}

// RFC 3676 section 4.2: soft line breaks (a line ending in a space) are joined, space-stuffing removed.
function unflow(text, delsp) {
  const lines = text.split('\r\n');
  let out = '';
  for (let k = 0; k < lines.length; k += 1) {
    let line = lines[k];
    if (line.startsWith(' ')) line = line.slice(1);
    const soft = line.endsWith(' ') && line !== '-- ' && k < lines.length - 1;
    if (soft) out += delsp ? line.slice(0, -1) : line;
    else out += line + (k < lines.length - 1 ? '\r\n' : '');
  }
  return out;
}

// The body text as the recipient reads it: decoded by Content-Transfer-Encoding, charset and format=flowed.
function decodeBody(message) {
  const cte = (message.one('content-transfer-encoding') ?? '7bit').replace(/\s+/g, '').toLowerCase();
  const raw = message.bodyRaw;
  let bytes;
  if (cte === 'quoted-printable') {
    const text = raw.replace(/[ \t]+(?=\r?\n|$)/g, '').replace(/=\r?\n/g, '');
    const out = [];
    for (let i = 0; i < text.length; i += 1) {
      if (text[i] === '=' && /^[0-9A-Fa-f]{2}$/.test(text.slice(i + 1, i + 3))) {
        out.push(parseInt(text.slice(i + 1, i + 3), 16));
        i += 2;
      } else out.push(text.charCodeAt(i) & 0xff);
    }
    bytes = Buffer.from(out);
  } else if (cte === 'base64') {
    bytes = Buffer.from(raw.replace(/[^A-Za-z0-9+/=]/g, ''), 'base64');
  } else {
    bytes = Buffer.from(raw, 'latin1');
  }
  const ct = contentType(message.one('content-type'));
  let text = decodeCharset(ct.params.charset ?? 'us-ascii', bytes);
  if ((ct.params.format ?? '').toLowerCase() === 'flowed') text = unflow(text, (ct.params.delsp ?? '').toLowerCase() === 'yes');
  return text;
}

const is4xx = (res) => res.status >= 400 && res.status < 500;

module.exports = {
  NOW, CONFIG, FORMS, VALID, request, startRelay, withRelay,
  parseMessage, unstructured, decodeWords, parseAddressList, contentType, decodeBody, is4xx,
};
