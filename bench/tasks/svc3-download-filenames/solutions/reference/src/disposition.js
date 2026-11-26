'use strict';

// The Content-Disposition header for a download (RFC 6266): `type` is "attachment" or "inline", `name` the name the
// browser saves the download under.
//
// Node refuses header values with characters above U+00FF, and raw Latin-1 or UTF-8 bytes in a header are read
// differently by different recipients, so the header is plain ASCII:
// - filename* (RFC 8187) carries the exact name as percent-encoded UTF-8. Everything but RFC 8187 attr-chars is
//   encoded, including the quote, the apostrophe, the semicolon, the backslash and the percent sign, so no name can
//   end the value, add a parameter or be decoded twice.
// - filename is the fallback for recipients without RFC 8187: the name with everything outside printable ASCII, and
//   the characters that are special in a quoted string or a path (", \, /, %), replaced by "_".
const ATTR_CHAR = /[A-Za-z0-9!#$&+\-.^_`|~]/;

function encodeExtValue(text) {
  let out = '';
  for (const byte of Buffer.from(text, 'utf8')) {
    const c = String.fromCharCode(byte);
    out += byte < 0x80 && ATTR_CHAR.test(c) ? c : `%${byte.toString(16).toUpperCase().padStart(2, '0')}`;
  }
  return out;
}

function asciiFallback(text) {
  const fallback = text.normalize('NFKD').replace(/[̀-ͯ]/g, '').replace(/[^\x20-\x7e]|["\\/%]/g, '_');
  return fallback.trim() === '' ? 'download' : fallback;
}

function contentDisposition(type, name) {
  const disposition = type === 'inline' ? 'inline' : 'attachment';
  return `${disposition}; filename="${asciiFallback(name)}"; filename*=UTF-8''${encodeExtValue(name)}`;
}

module.exports = { contentDisposition, encodeExtValue, asciiFallback };
