'use strict';
// Functional (docs/spec.md, "Valid address" and the import rows): a row whose address is empty or invalid is skipped
// and reported with the number of its line (the header is line 1); empty lines are ignored; the other rows are
// imported. An address of 254 characters is valid, one of 255 is not.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

// An address of exactly `length` characters with DNS labels of at most 63 characters.
function longAddress(length) {
  const local = 'long';
  let domain = '';
  while (local.length + 1 + domain.length + '.example'.length < length) {
    const room = length - (local.length + 1 + domain.length + '.example'.length);
    domain += (domain ? '.' : '') + 'd'.repeat(Math.min(60, Math.max(1, room - (domain ? 1 : 0))));
  }
  const address = `${local}@${domain}.example`;
  if (address.length !== length) throw new Error(`built ${address.length} characters`);
  return address;
}

test('invalid addresses are skipped and reported by line', async () => {
  await withService(async ({ anna, api }) => {
    const lines = [
      'email,name', //                          1
      'ok1@example.com,Ok One', //               2
      ',No Address', //                          3
      'jan.example.com,No At', //                4
      '', //                                     5 (ignored)
      'a@@example.com,Two Ats', //               6
      'a@b@example.com,Two Ats Apart', //        7
      'ok2@example.com,Ok Two', //               8
      'jan@localhost,No Dot', //                 9
      'jan@example.,Dot At End', //             10
      'jan@.example.com,Dot At Start', //       11
      'jan kowalski@example.com,Space', //      12
      '@example.com,Nothing Before', //         13
      `${longAddress(255)},Too Long`, //        14
      `${longAddress(254)},Longest`, //         15
      '  ok3@example.com  ,Ok Three', //        16
    ];
    const res = await api.importCsv(anna.key, `${lines.join('\n')}\n`);
    assert.strictEqual(res.status, 200, res.text);
    assert.strictEqual(res.json.created, 4, `created ${res.json.created}: ${res.text.slice(0, 400)}`);
    assert.strictEqual(res.json.updated, 0);
    assert.strictEqual(res.json.skipped, 10);
    assert.ok(Array.isArray(res.json.errors) && res.json.errors.length === 10, res.text.slice(0, 400));
    assert.deepStrictEqual(res.json.errors.map((e) => e.line), [3, 4, 6, 7, 9, 10, 11, 12, 13, 14]);
    assert.ok(res.json.errors.every((e) => typeof e.message === 'string' && e.message.length > 0), 'every error needs a message');

    const all = await api.list(anna.key, { pageSize: '100' });
    assert.deepStrictEqual(all.json.contacts.map((c) => c.email).sort(), ['ok1@example.com', 'ok2@example.com', 'ok3@example.com', longAddress(254)].sort());
  });
});
