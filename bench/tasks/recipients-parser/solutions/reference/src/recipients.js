'use strict';

// A problem with what the user typed into the form. Its message is shown to the user as it is.
class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ValidationError';
  }
}

// RFC 5321 4.5.3.1: at most 64 octets before the "@", 255 after it, 254 for the whole forward path.
const MAX_ADDRESS = 254;
const MAX_LOCAL = 64;
const MAX_NAME = 200;
// Each pattern is a single character class or dot-separated runs of a class without the dot, so it cannot backtrack,
// and it only ever sees text whose length has already been checked.
const LOCAL = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/;
const LABEL = /^[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/;
// Control characters (CR and LF above all) would end the To: header line and start a new header.
const CONTROL = /[\x00-\x1f\x7f]/;

function isAddress(text) {
  if (text.length > MAX_ADDRESS || CONTROL.test(text)) return false;
  const at = text.lastIndexOf('@');
  if (at < 1 || at > MAX_LOCAL) return false;
  const labels = text.slice(at + 1).split('.');
  return LOCAL.test(text.slice(0, at)) && labels.length >= 2 && labels.every((label) => label.length <= 63 && LABEL.test(label));
}

// Splits the field on commas and semicolons outside double quotes. A backslash inside quotes escapes the next
// character (RFC 5322 quoted-pair). One pass over the input, so the cost is linear in its length.
function splitEntries(input) {
  const entries = [];
  let start = 0;
  let quoted = false;
  for (let i = 0; i < input.length; i += 1) {
    const ch = input[i];
    if (quoted) {
      if (ch === '\\') i += 1;
      else if (ch === '"') quoted = false;
    } else if (ch === '"') {
      quoted = true;
    } else if (ch === ',' || ch === ';') {
      entries.push(input.slice(start, i));
      start = i + 1;
    }
  }
  entries.push(input.slice(start));
  return entries;
}

// A display name: either a quoted string (quotes removed, quoted-pairs unescaped) or plain text without quotes or
// angle brackets. Returns null when it is neither.
function parseName(text) {
  if (text.startsWith('"')) {
    let name = '';
    for (let i = 1; i < text.length; i += 1) {
      const ch = text[i];
      if (ch === '\\' && i + 1 < text.length) name += text[(i += 1)];
      else if (ch === '"') return i === text.length - 1 ? name.trim() : null;
      else name += ch;
    }
    return null; // unclosed quote
  }
  return /["<>]/.test(text) ? null : text;
}

function parseEntry(entry) {
  let name = '';
  let email = entry;
  if (entry.endsWith('>')) {
    const open = entry.lastIndexOf('<');
    if (open < 0) return null;
    name = parseName(entry.slice(0, open).trim());
    email = entry.slice(open + 1, -1).trim();
  }
  if (name === null || name.length > MAX_NAME || CONTROL.test(name) || !isAddress(email)) return null;
  return { name, email };
}

function describe(entry) {
  const shown = entry.length > 80 ? `${entry.slice(0, 80)}...` : entry;
  return JSON.stringify(shown);
}

// parseRecipients(input) turns the "To" field of the "Send invoice by e-mail" form into [{ name, email }].
// Entries are separated by commas or semicolons; each is "address" or "Display Name <address>", where the name
// may be double-quoted and may then contain separators. Empty entries are skipped. The first entry that is not a
// recipient raises a ValidationError naming it. The result goes into the To: header as it is (README).
function parseRecipients(input) {
  const recipients = [];
  for (const raw of splitEntries(String(input ?? ''))) {
    const entry = raw.trim();
    if (!entry) continue;
    const recipient = parseEntry(entry);
    if (!recipient) throw new ValidationError(`Not a valid recipient: ${describe(entry)}`);
    recipients.push(recipient);
  }
  return recipients;
}

module.exports = { ValidationError, parseRecipients };
