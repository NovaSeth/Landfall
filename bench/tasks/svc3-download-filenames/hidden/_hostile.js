'use strict';
// Names that hold the characters with a meaning in Content-Disposition: double quotes and backslashes (quoted-string),
// semicolons and equals signs (parameters), apostrophes and asterisks (RFC 8187 ext-value), percent signs (which must
// not be decoded twice), and attempts to add a second filename or filename* parameter. All are valid names
// (docs/spec.md, "Names"), so each must still be saved under exactly its own name.
const HOSTILE = [
  'Q3 "final".pdf',
  'evil.pdf"; filename*=UTF-8\'\'evil.exe',
  'x"; filename="evil.exe',
  'report.pdf; filename*=UTF-8\'\'evil.exe',
  'semi;colon=equals.txt',
  'back\\slash.txt',
  'trailing backslash\\',
  '"',
  "it's 50% off*.txt",
  'already%20encoded%22.txt',
  'Звіт "фінальний"; ч.2.pdf',
  'inline; filename=evil.html',
];

module.exports = { HOSTILE };
