'use strict';
const crypto = require('node:crypto');

// Builds one message in the Internet Message Format (RFC 5322) for a relay without SMTPUTF8:
// - header field bodies are US-ASCII; other text goes out as RFC 2047 encoded words of whole characters;
// - recipient data is one line: line breaks and other control characters become spaces, so they can never start a
//   header field of their own;
// - every line ends in CRLF and stays far below 998 octets: the body is quoted-printable (RFC 2045 section 6.7).
const MAX_WORD = 75;
const MAX_LINE = 76;
const ATOMS = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?: [A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/;
const PRINTABLE = /^[\x20-\x7e]*$/;
const DAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const oneLine = (text) => String(text).replace(/[\x00-\x1f\x7f]+/g, ' ');
const word = (text) => `=?UTF-8?B?${Buffer.from(text, 'utf8').toString('base64')}?=`;
const plain = (text) => PRINTABLE.test(text) && !text.includes('=?');

// Encoded words of at most 75 characters each; a character is never split between two words.
function encodedWords(text) {
  const words = [];
  let chunk = '';
  for (const char of text) {
    if (chunk && word(chunk + char).length > MAX_WORD) {
      words.push(word(chunk));
      chunk = '';
    }
    chunk += char;
  }
  if (chunk) words.push(word(chunk));
  return words.join('\r\n ');
}

// An unstructured field body (Subject).
function unstructured(text) {
  const line = oneLine(text);
  return plain(line) && line.length <= 900 ? line : encodedWords(line);
}

// A display name: atoms as they are, other printable ASCII as a quoted string, anything else as encoded words.
function phrase(text) {
  const line = oneLine(text);
  if (ATOMS.test(line)) return line;
  if (plain(line) && line.length <= 900) return `"${line.replace(/["\\]/g, '\\$&')}"`;
  return encodedWords(line);
}

const mailbox = (name, address) => `${phrase(name)} <${address}>`;

function date(ms) {
  const d = new Date(ms);
  const two = (n) => String(n).padStart(2, '0');
  return `${DAYS[d.getUTCDay()]}, ${two(d.getUTCDate())} ${MONTHS[d.getUTCMonth()]} ${d.getUTCFullYear()} ${two(d.getUTCHours())}:${two(d.getUTCMinutes())}:${two(d.getUTCSeconds())} +0000`;
}

// One line of text as quoted-printable lines of at most 76 characters, joined by soft line breaks.
function encodeLine(line) {
  const bytes = Buffer.from(line, 'utf8');
  const out = [];
  let current = '';
  bytes.forEach((b, i) => {
    const literal = (b >= 33 && b <= 126 && b !== 61) || ((b === 32 || b === 9) && i < bytes.length - 1);
    const token = literal ? String.fromCharCode(b) : `=${b.toString(16).toUpperCase().padStart(2, '0')}`;
    if (current.length + token.length > MAX_LINE - 1) {
      out.push(`${current}=`);
      current = '';
    }
    current += token;
  });
  out.push(current);
  return out.join('\r\n');
}

const quotedPrintable = (text) => text.split(/\r\n|\r|\n/).map(encodeLine).join('\r\n');

function buildMessage({ from, to, subject, body, time, unsubscribeUrl }) {
  const domain = from.address.slice(from.address.lastIndexOf('@') + 1);
  const header = [
    `From: ${mailbox(from.name, from.address)}`,
    `To: ${mailbox(to.name, to.address)}`,
    `Subject: ${unstructured(subject)}`,
    `Date: ${date(time)}`,
    `Message-ID: <${crypto.randomUUID()}@${domain}>`,
    'MIME-Version: 1.0',
    'Content-Type: text/plain; charset=utf-8',
    'Content-Transfer-Encoding: quoted-printable',
    `List-Unsubscribe: <${unsubscribeUrl}>`,
    // RFC 8058: mailbox providers unsubscribe with one POST, without the confirmation page.
    'List-Unsubscribe-Post: List-Unsubscribe=One-Click',
  ];
  return `${header.join('\r\n')}\r\n\r\n${quotedPrintable(body)}\r\n`;
}

module.exports = { buildMessage, quotedPrintable, unstructured, phrase };
