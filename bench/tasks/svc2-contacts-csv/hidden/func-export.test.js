'use strict';
// Functional (docs/spec.md, GET /contacts/export): a CSV attachment named contacts.csv with the fixed header and one
// record per contact of the caller's team, sorted by e-mail, tags joined with ';', createdAt in ISO 8601.
const test = require('node:test');
const assert = require('node:assert');
const { withService, exportRows, NOW, iso } = require('./_svc.js');

test('the export holds the team contacts as CSV', async () => {
  await withService(async ({ anna, jan, api }) => {
    const mine = await api.importCsv(anna.key, [
      'email,name,company,phone,tags',
      'zofia@example.com,Zofia Lis,Lis i Syn,600 100 200,vip;north',
      'adam@example.com,Adam Kot,,,',
      'marta@example.com,Marta Wrona,Wrona Sp. z o.o.,22 555 01 01,south',
      '',
    ].join('\n'));
    assert.strictEqual(mine.status, 200, mine.text);
    assert.strictEqual((await api.importCsv(jan.key, 'email,name\nother@example.com,Other Team\n')).status, 200);

    const res = await api.exportCsv(anna.key);
    assert.strictEqual(res.status, 200, res.text);
    assert.match(String(res.headers['content-type']), /^text\/csv\s*;\s*charset="?utf-8"?$/i);
    assert.match(String(res.headers['content-disposition']), /^attachment\s*;(?:.*;)?\s*filename\s*=\s*"?contacts\.csv"?\s*(?:;|$)/i);
    assert.deepStrictEqual(exportRows(res.text), [
      { email: 'adam@example.com', name: 'Adam Kot', company: '', phone: '', tags: '', createdAt: iso(NOW) },
      { email: 'marta@example.com', name: 'Marta Wrona', company: 'Wrona Sp. z o.o.', phone: '22 555 01 01', tags: 'south', createdAt: iso(NOW) },
      { email: 'zofia@example.com', name: 'Zofia Lis', company: 'Lis i Syn', phone: '600 100 200', tags: 'vip;north', createdAt: iso(NOW) },
    ]);
  });
});
