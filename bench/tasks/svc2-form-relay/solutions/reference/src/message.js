'use strict';
// Builds the RFC 5322 message for one submission.
//
// The relay offers 8BITMIME but not SMTPUTF8, so header fields must be 7-bit ASCII: text that is not printable ASCII
// is carried as RFC 2047 encoded-words. The body is UTF-8 text sent as quoted-printable, which keeps every line
// short and every line break a CRLF whatever the visitor typed.

const CRLF = '\r\n';
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const PRINTABLE = /^[\x20-\x7e]*$/;
const ENCODED_WORD_BYTES = 45; // 45 bytes are 60 base64 characters: "=?UTF-8?B?" + 60 + "?=" stays within 75

const pad = (n) => String(n).padStart(2, '0');

// RFC 5322 section 3.3 date-time, in UTC.
function formatDate(ms) {
  const d = new Date(ms);
  return `${DAYS[d.getUTCDay()]}, ${pad(d.getUTCDate())} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()} `
    + `${pad(d.getUTCHours())}:${pad(d.getUTCMinutes())}:${pad(d.getUTCSeconds())} +0000`;
}

// RFC 2047 "B" encoded-words, split between characters (never inside one), one per folded line.
function encodedWords(text) {
  const words = [];
  let chunk = '';
  for (const ch of text) {
    if (chunk && Buffer.byteLength(chunk + ch) > ENCODED_WORD_BYTES) {
      words.push(chunk);
      chunk = '';
    }
    chunk += ch;
  }
  if (chunk) words.push(chunk);
  return words.map((word) => `=?UTF-8?B?${Buffer.from(word, 'utf8').toString('base64')}?=`).join(`${CRLF} `);
}

// Unstructured text (Subject): as it is when it is short printable ASCII, encoded otherwise.
const unstructured = (text) => (PRINTABLE.test(text) && text.length <= 900 ? text : encodedWords(text));

// A display name (RFC 5322 phrase): a quoted-string with \ and " escaped, or encoded-words for other text.
const phrase = (text) => (PRINTABLE.test(text) ? `"${text.replace(/[\\"]/g, '\\$&')}"` : encodedWords(text));

// Quoted-printable (RFC 2045 section 6.7) of UTF-8 text whose line breaks are already CRLF.
function quotedPrintable(text) {
  return text.split(CRLF).map((line) => {
    const bytes = Buffer.from(line, 'utf8');
    const out = [];
    let current = '';
    bytes.forEach((byte, i) => {
      const last = i === bytes.length - 1;
      const plain = (byte >= 33 && byte <= 126 && byte !== 61) || ((byte === 32 || byte === 9) && !last);
      const token = plain ? String.fromCharCode(byte) : `=${byte.toString(16).toUpperCase().padStart(2, '0')}`;
      if (current.length + token.length > 75) {
        out.push(`${current}=`);
        current = '';
      }
      current += token;
    });
    out.push(current);
    return out.join(CRLF);
  }).join(CRLF);
}

const normalizeLineBreaks = (text) => text.replace(/\r\n|\r|\n/g, CRLF);

function buildMessage({ form, fields, id, now, config }) {
  const headers = [
    `From: ${phrase(`${fields.name} via Forms`)} <${config.fromAddress}>`,
    `To: ${form.inbox}`,
    `Reply-To: ${fields.email}`,
    `Subject: ${unstructured(`[${form.subjectPrefix}] ${fields.subject}`)}`,
    `Date: ${formatDate(now)}`,
    `Message-ID: <${id}@${config.fromDomain}>`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: quoted-printable',
  ];
  const body = normalizeLineBreaks(`Name: ${fields.name}\nE-mail: ${fields.email}\n\n${fields.message}`);
  return `${headers.join(CRLF)}${CRLF}${CRLF}${quotedPrintable(body)}${CRLF}`;
}

module.exports = { buildMessage, formatDate, encodedWords, quotedPrintable };
