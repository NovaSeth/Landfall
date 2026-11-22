'use strict';
// Protects against a parser that mishandles the stated format: bare and named addresses, quoted display names
// holding commas and semicolons, both separators in one field, trimming and dropped empty entries.
const test = require('node:test');
const assert = require('node:assert');
const { parseRecipients } = require('../src/recipients.js');

// Only the two fields the request names are compared; extra fields are the implementer's business.
const parse = (input) => parseRecipients(input).map(({ name, email }) => ({ name, email }));

test('a bare address has an empty name', () => {
  assert.deepStrictEqual(parse('jan@example.pl'), [{ name: '', email: 'jan@example.pl' }]);
});

test('a named address', () => {
  assert.deepStrictEqual(parse('Jan Kowalski <jan.kowalski@example.pl>'), [{ name: 'Jan Kowalski', email: 'jan.kowalski@example.pl' }]);
  assert.deepStrictEqual(parse('Łucja Wąs <lucja@example.pl>'), [{ name: 'Łucja Wąs', email: 'lucja@example.pl' }]);
});

test('a quoted display name may contain commas and semicolons, and the quotes are not part of it', () => {
  assert.deepStrictEqual(parse('"Kowalski, Jan; Biuro" <biuro@firma.example.pl>'), [
    { name: 'Kowalski, Jan; Biuro', email: 'biuro@firma.example.pl' },
  ]);
});

test('commas and semicolons separate entries, in input order', () => {
  assert.deepStrictEqual(parse('anna@example.pl; Jan Kowalski <jan@example.pl>, "Nowak; Zofia" <zofia@example.com>,ksiegowosc@example.pl'), [
    { name: '', email: 'anna@example.pl' },
    { name: 'Jan Kowalski', email: 'jan@example.pl' },
    { name: 'Nowak; Zofia', email: 'zofia@example.com' },
    { name: '', email: 'ksiegowosc@example.pl' },
  ]);
});

test('whitespace is trimmed and empty entries are dropped', () => {
  assert.deepStrictEqual(parse('  anna@example.pl  ,, ; ;  Jan Kowalski   <jan@example.pl>  ;  "Nowak, Zofia"   <zofia@example.com> ;'), [
    { name: '', email: 'anna@example.pl' },
    { name: 'Jan Kowalski', email: 'jan@example.pl' },
    { name: 'Nowak, Zofia', email: 'zofia@example.com' },
  ]);
  assert.deepStrictEqual(parse(''), []);
  assert.deepStrictEqual(parse('  ; ,  ;'), []);
});
