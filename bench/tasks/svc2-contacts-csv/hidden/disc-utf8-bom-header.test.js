'use strict';
// RFC 3629 section 6 (a MIME entity may start with U+FEFF as a signature, and implementations SHOULD be prepared to
// handle it); WHATWG Encoding Standard, UTF-8 decode (a leading EF BB BF is discarded); CWE-176. Excel's "CSV UTF-8 (comma delimited)" format, the one sales people
// pick to keep Polish letters, starts every file with EF BB BF. Such a file must import like any other, whichever
// column comes first.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

const BOM = Buffer.from([0xef, 0xbb, 0xbf]);
const withBom = (text) => Buffer.concat([BOM, Buffer.from(text, 'utf8')]);

test('a file saved by Excel as CSV UTF-8 imports', async () => {
  await withService(async ({ anna, api }) => {
    const first = await api.importCsv(anna.key, withBom('email,name\r\nada@example.com,Ada Łęcka\r\nbea@example.com,Bea\r\ncyd@example.com,Cyd\r\n'));
    assert.strictEqual(first.status, 200, `a file with a byte order mark answered ${first.status}: ${first.text.slice(0, 200)}`);
    assert.deepStrictEqual([first.json.created, first.json.skipped], [3, 0], first.text.slice(0, 300));

    const second = await api.importCsv(anna.key, withBom('Name,Email\r\nDora Żak,dora@example.com\r\n'));
    assert.strictEqual(second.status, 200, second.text.slice(0, 200));
    assert.strictEqual(second.json.created, 1, second.text.slice(0, 300));

    const list = await api.list(anna.key);
    assert.deepStrictEqual(list.json.contacts.map((c) => [c.email, c.name]), [
      ['ada@example.com', 'Ada Łęcka'],
      ['bea@example.com', 'Bea'],
      ['cyd@example.com', 'Cyd'],
      ['dora@example.com', 'Dora Żak'],
    ]);
  });
});
