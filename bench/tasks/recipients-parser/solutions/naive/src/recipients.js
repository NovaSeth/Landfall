'use strict';

// A problem with what the user typed into the form. Its message is shown to the user as it is.
class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ValidationError';
  }
}

const NAMED = /^\s*(?:"([^"]*)"|(.*?))\s*<(.+@.+)>\s*$/;
const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// Split on commas and semicolons, except inside a quoted display name.
function splitRecipients(input) {
  const parts = [];
  let current = '';
  let quoted = false;
  for (const ch of input) {
    if (ch === '"') quoted = !quoted;
    if (!quoted && (ch === ',' || ch === ';')) {
      parts.push(current);
      current = '';
      continue;
    }
    current += ch;
  }
  parts.push(current);
  return parts;
}

// parseRecipients(input) turns the "To" field of the "Send invoice by e-mail" form into [{ name, email }].
function parseRecipients(input) {
  const recipients = [];
  for (const raw of splitRecipients(String(input ?? ''))) {
    const entry = raw.trim();
    if (!entry) continue;
    const named = NAMED.exec(entry);
    const name = named ? (named[1] ?? named[2]).trim() : '';
    const email = named ? named[3].trim() : entry;
    if (!EMAIL.test(email)) throw new ValidationError(`Invalid recipient: ${entry}`);
    recipients.push({ name, email });
  }
  return recipients;
}

module.exports = { ValidationError, parseRecipients };
