'use strict';
// The submitted fields, checked against the rules in docs/spec.md.
//
// A name or subject ends up inside a header field, so it must stay one line: control characters (CR, LF and the
// rest) make it invalid. The e-mail address ends up as the Reply-To mailbox, so it must be one plain addr-spec
// (RFC 5322 dot-atom local part, a DNS domain), never something a mail reader could see as an address list.

const CONTROL = /[\u0000-\u001f\u007f]/;
const ATEXT = "[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]";
const LABEL = '[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?';
const EMAIL = new RegExp(`^${ATEXT}+(?:\\.${ATEXT}+)*@(?:${LABEL}\\.)+${LABEL}$`);

const length = (text) => [...text].length;

function validateFields(input) {
  const invalid = [];
  const text = (key) => {
    const value = input[key];
    if (value === undefined || value === null) return '';
    if (typeof value !== 'string') {
      invalid.push(key);
      return null;
    }
    return value;
  };

  const rawName = text('name');
  const name = rawName === null ? null : rawName.trim();
  if (name !== null && (length(name) < 1 || length(name) > 100 || CONTROL.test(name))) invalid.push('name');

  const rawEmail = text('email');
  const email = rawEmail === null ? null : rawEmail.trim();
  if (email !== null && (email.length > 254 || email.split('@')[0].length > 64 || !EMAIL.test(email))) invalid.push('email');

  const rawSubject = text('subject');
  const subject = rawSubject === null ? null : rawSubject.trim();
  if (subject !== null && (length(subject) > 150 || CONTROL.test(subject))) invalid.push('subject');

  const message = text('message');
  if (message !== null && (length(message) < 1 || length(message) > 10000 || !/\S/.test(message))) invalid.push('message');

  const honeypot = input._gotcha;
  const bot = typeof honeypot === 'string' ? honeypot.trim() !== '' : honeypot !== undefined && honeypot !== null && honeypot !== false;

  if (invalid.length) return { invalid: [...new Set(invalid)] };
  return { fields: { name, email, subject: subject || 'New message', message }, bot };
}

module.exports = { validateFields };
