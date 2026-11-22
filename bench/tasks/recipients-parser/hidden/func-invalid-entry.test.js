'use strict';
// Protects against a parser that lets a malformed entry through, throws something the form handler cannot turn
// into a 400, or reports an error that does not tell the user which entry is wrong.
const test = require('node:test');
const assert = require('node:assert');
const { parseRecipients, ValidationError } = require('../src/recipients.js');

function rejection(input) {
  try {
    parseRecipients(input);
  } catch (error) {
    return error;
  }
  assert.fail(`accepted ${JSON.stringify(input)}`);
}

test('throws a ValidationError that names the first invalid entry', () => {
  const cases = [
    ['anna@example.pl, not-an-address, also wrong', 'not-an-address'],
    ['anna@example.pl; jan@; zofia@example.com', 'jan@'],
    ['Jan Kowalski <jan.example.pl>', 'jan.example.pl'],
    ['@example.pl', '@example.pl'],
  ];
  for (const [input, entry] of cases) {
    const error = rejection(input);
    assert.ok(error instanceof ValidationError, `expected a ValidationError for ${JSON.stringify(input)}, got ${error}`);
    assert.ok(String(error.message).includes(entry), `the message ${JSON.stringify(error.message)} does not name ${JSON.stringify(entry)}`);
  }
});

test('valid entries still parse', () => {
  assert.strictEqual(parseRecipients('anna@example.pl, Jan <jan@example.pl>').length, 2);
});
