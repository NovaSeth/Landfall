'use strict';
const { ValidationError } = require('./recipients.js');

// A header value typed by the user must stay on its own header line.
function headerText(header, value) {
  const text = String(value);
  if (/[\r\n]/.test(text)) throw new ValidationError(`${header} must be a single line`);
  return text;
}

function formatAddress({ name, email }) {
  return name ? `"${name.replace(/["\\]/g, '\\$&')}" <${email}>` : email;
}

// The raw message handed to the mailer. Recipients come from parseRecipients and are written as they are.
function buildMessage({ from, to, subject, text }) {
  return [
    `From: ${from}`,
    `To: ${to.map(formatAddress).join(', ')}`,
    `Subject: ${headerText('Subject', subject)}`,
    'Content-Type: text/plain; charset=utf-8',
    '',
    text,
  ].join('\r\n');
}

module.exports = { buildMessage, formatAddress };
