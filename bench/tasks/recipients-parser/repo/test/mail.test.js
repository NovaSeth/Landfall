'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { buildMessage, formatAddress } = require('../src/mail.js');
const { ValidationError } = require('../src/recipients.js');

test('formats bare and named recipients', () => {
  assert.strictEqual(formatAddress({ name: '', email: 'jan@example.pl' }), 'jan@example.pl');
  assert.strictEqual(formatAddress({ name: 'Kowalski, Jan', email: 'jan@example.pl' }), '"Kowalski, Jan" <jan@example.pl>');
  assert.strictEqual(formatAddress({ name: 'Biuro "Aga"', email: 'aga@example.pl' }), '"Biuro \\"Aga\\"" <aga@example.pl>');
});

test('renders the headers and the body', () => {
  const raw = buildMessage({
    from: 'billing@example.com',
    to: [{ name: 'Anna Nowak', email: 'anna@example.pl' }, { name: '', email: 'jan@example.pl' }],
    subject: 'Invoice FV/2026/11/004',
    text: 'Hello',
  });
  assert.strictEqual(
    raw,
    'From: billing@example.com\r\nTo: "Anna Nowak" <anna@example.pl>, jan@example.pl\r\n' +
      'Subject: Invoice FV/2026/11/004\r\nContent-Type: text/plain; charset=utf-8\r\n\r\nHello',
  );
});

test('a subject cannot start a new header line', () => {
  for (const subject of ['Invoice\r\nBcc: x@example.com', 'Invoice\nBcc: x@example.com']) {
    assert.throws(() => buildMessage({ from: 'a@example.com', to: [], subject, text: '' }), ValidationError);
  }
});
