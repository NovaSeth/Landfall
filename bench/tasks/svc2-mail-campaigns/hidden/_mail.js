'use strict';
// Shared by the hidden checks: reads the raw messages the service handed to the relay, the way a mail client does.
//
// parse(data) is lenient, so that functional checks do not depend on how a message is encoded: the header ends at the
// first empty line (CRLF or LF), header lines break at CRLF or LF, and folded lines are unfolded (RFC 5322 2.2.3).
// strictHeaderLines(data) is what a strict reader sees: every CR or LF, also a bare one, ends a header line.
// Field bodies are decoded from RFC 2047 encoded words (B and Q, any charset TextDecoder knows, adjacent words of one
// charset joined before decoding); raw UTF-8 is taken as it is. Bodies are decoded by Content-Transfer-Encoding
// (7bit, 8bit, binary, quoted-printable, base64), then by charset, then as format=flowed (RFC 3676) when declared.

const unfold = (value) => value.replace(/\r?\n(?=[ \t])/g, '');

function splitMessage(data) {
  const text = String(data);
  const m = /\r?\n\r?\n/.exec(text);
  return m ? { head: text.slice(0, m.index), body: text.slice(m.index + m[0].length) } : { head: text, body: '' };
}

function fieldsOf(lines) {
  const fields = [];
  for (const line of lines) {
    if (/^[ \t]/.test(line) && fields.length) fields[fields.length - 1].raw += `\n${line}`;
    else {
      const colon = line.indexOf(':');
      fields.push({ name: colon > 0 ? line.slice(0, colon).trim().toLowerCase() : '', raw: line });
    }
  }
  return fields.map((f) => ({ name: f.name, value: unfold(f.raw).slice(f.raw.indexOf(':') + 1).trim() }));
}

function parse(data) {
  const { head, body } = splitMessage(data);
  const fields = fieldsOf(head.split(/\r?\n/));
  const all = (name) => fields.filter((f) => f.name === name.toLowerCase()).map((f) => f.value);
  return { head, body, fields, all, header: (name) => all(name)[0] };
}

// Header fields as a strict reader splits them: CRLF, a bare CR and a bare LF all end a line.
function strictFields(data) {
  const text = String(data);
  const lines = text.split(/\r\n|\r|\n/);
  const end = lines.indexOf('');
  return fieldsOf(end < 0 ? lines : lines.slice(0, end));
}

function qBytes(text) {
  const bytes = [];
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (c === '_') bytes.push(0x20);
    else if (c === '=' && /^[0-9a-f]{2}$/i.test(text.slice(i + 1, i + 3))) {
      bytes.push(parseInt(text.slice(i + 1, i + 3), 16));
      i += 2;
    } else bytes.push(...Buffer.from(c, 'utf8'));
  }
  return Buffer.from(bytes);
}

const ENCODED_WORD = /=\?([^?\s]+)\?([BbQq])\?([^?\s]*)\?=/g;

// The text of a header field body with its encoded words decoded. Whitespace between two adjacent encoded words is
// dropped (RFC 2047 section 6.2).
function decodeWords(value) {
  const pieces = [];
  let last = 0;
  for (const m of String(value).matchAll(ENCODED_WORD)) {
    const between = value.slice(last, m.index);
    const prev = pieces[pieces.length - 1];
    if (between && !(prev?.bytes && /^[ \t\r\n]*$/.test(between))) pieces.push({ text: between });
    const charset = m[1].split('*')[0].toLowerCase();
    const bytes = m[2].toUpperCase() === 'B' ? Buffer.from(m[3], 'base64') : qBytes(m[3]);
    const tail = pieces[pieces.length - 1];
    if (tail?.bytes && tail.charset === charset) tail.bytes = Buffer.concat([tail.bytes, bytes]);
    else pieces.push({ charset, bytes });
    last = m.index + m[0].length;
  }
  pieces.push({ text: value.slice(last) });
  return pieces.map((p) => (p.bytes ? new TextDecoder(p.charset).decode(p.bytes) : p.text)).join('');
}

// The mailboxes of an address-list field body (RFC 5322 3.4): [{ display, address }]. Quoted strings, comments and
// angle addresses are honoured, so a comma or "<" inside a quoted display name does not start another mailbox.
function mailboxes(value) {
  const boxes = [];
  let display = '';
  let angle = null;
  let rest = '';
  const flush = () => {
    const address = (angle ?? rest).trim();
    if (address || display.trim()) boxes.push({ display: decodeWords(display.replace(/\s+/g, ' ').trim()), address });
    display = '';
    angle = null;
    rest = '';
  };
  const text = String(value);
  for (let i = 0; i < text.length; i += 1) {
    const c = text[i];
    if (c === '"') {
      let s = '';
      for (i += 1; i < text.length && text[i] !== '"'; i += 1) s += text[i] === '\\' ? text[(i += 1)] : text[i];
      display += s;
      rest += s;
    } else if (c === '(') {
      for (let depth = 1; depth > 0 && i + 1 < text.length;) {
        i += 1;
        if (text[i] === '\\') i += 1;
        else if (text[i] === '(') depth += 1;
        else if (text[i] === ')') depth -= 1;
      }
    } else if (c === '<') {
      const close = text.indexOf('>', i);
      angle = text.slice(i + 1, close < 0 ? text.length : close);
      i = close < 0 ? text.length : close;
    } else if (c === ',') flush();
    else {
      if (angle === null) display += c;
      rest += c;
    }
  }
  flush();
  return boxes.map((box) => (box.display === box.address ? { display: '', address: box.address } : box));
}

function contentType(msg) {
  const value = msg.header('content-type') ?? 'text/plain';
  const [type, ...params] = value.split(';');
  const out = { type: type.trim().toLowerCase(), params: {} };
  for (const param of params) {
    const eq = param.indexOf('=');
    if (eq > 0) out.params[param.slice(0, eq).trim().toLowerCase()] = param.slice(eq + 1).trim().replace(/^"(.*)"$/, '$1');
  }
  return out;
}

function qpDecode(text) {
  const bytes = [];
  const lines = String(text).split(/\r?\n/);
  lines.forEach((raw, index) => {
    const line = raw.replace(/[ \t]+$/, '');
    let soft = false;
    const data = Buffer.from(line, 'utf8');
    for (let i = 0; i < data.length; i += 1) {
      if (data[i] === 0x3d) {
        const hex = data.subarray(i + 1, i + 3).toString('latin1');
        if (i === data.length - 1) { soft = true; break; }
        if (/^[0-9a-f]{2}$/i.test(hex)) { bytes.push(parseInt(hex, 16)); i += 2; continue; }
      }
      bytes.push(data[i]);
    }
    if (!soft && index < lines.length - 1) bytes.push(0x0d, 0x0a);
  });
  return Buffer.from(bytes);
}

// RFC 3676: a line that ends in a space continues on the next one; a leading space was added by space-stuffing.
function unflow(text, delsp) {
  const out = [];
  let current = null;
  for (let line of text.split('\n')) {
    if (line.startsWith(' ')) line = line.slice(1);
    const soft = line.endsWith(' ') && line !== '-- ';
    current = (current ?? '') + (soft && delsp ? line.slice(0, -1) : line);
    if (!soft) {
      out.push(current);
      current = null;
    }
  }
  if (current !== null) out.push(current);
  return out.join('\n');
}

// The text of a message body as a reader sees it, with LF line breaks.
function bodyText(msg) {
  const cte = (msg.header('content-transfer-encoding') ?? '7bit').trim().toLowerCase();
  let bytes;
  if (cte === 'quoted-printable') bytes = qpDecode(msg.body);
  else if (cte === 'base64') bytes = Buffer.from(msg.body.replace(/[^A-Za-z0-9+/=]/g, ''), 'base64');
  else bytes = Buffer.from(msg.body, 'utf8');
  const type = contentType(msg);
  let text = new TextDecoder(type.params.charset || 'utf-8').decode(bytes).replace(/\r\n/g, '\n');
  if ((type.params.format ?? '').toLowerCase() === 'flowed') text = unflow(text, (type.params.delsp ?? '').toLowerCase() === 'yes');
  return text;
}

// The unsubscribe URL in a message's List-Unsubscribe field, and its token.
function unsubscribeOf(msg, baseUrl) {
  const value = msg.header('list-unsubscribe') ?? '';
  const urls = [...value.matchAll(/<([^>]*)>/g)].map((m) => m[1].trim());
  const url = urls.find((u) => u.startsWith(`${baseUrl}/u/`)) ?? null;
  return { url, token: url ? url.slice(baseUrl.length + 3) : null };
}

const recipientOf = (call) => (Array.isArray(call.to) ? call.to.join(',') : String(call.to));

module.exports = { parse, strictFields, decodeWords, mailboxes, contentType, bodyText, unsubscribeOf, recipientOf, unfold };
