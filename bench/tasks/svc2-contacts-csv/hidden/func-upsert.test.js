'use strict';
// Functional (docs/spec.md, import rows): addresses are compared case-insensitively within the team; a row for an
// existing contact replaces the non-empty values and keeps the others, its id and createdAt, and counts as updated;
// when a file names an address twice, only the last row is used and the address counts once.
const test = require('node:test');
const assert = require('node:assert');
const { withService, NOW, iso } = require('./_svc.js');

test('rows update existing contacts by address', async () => {
  await withService(async ({ anna, piotr, api, setNow }) => {
    const first = await api.importCsv(anna.key, 'email,name,company,phone,tags\nanna@example.com,Anna,Acme,600 100 200,vip\n');
    assert.strictEqual(first.status, 200, first.text);
    const before = (await api.list(anna.key)).json.contacts[0];

    setNow(NOW + 3_600_000);
    const second = await api.importCsv(piotr.key, [
      'email,name,company,phone,tags',
      'ANNA@Example.COM,,NewCo,,north;south',
      'bob@example.com,Bob One,First Co,,',
      'Bob@Example.com,Bob Two,,,',
      '',
    ].join('\n'));
    assert.strictEqual(second.status, 200, second.text);
    assert.deepStrictEqual([second.json.created, second.json.updated, second.json.skipped], [1, 1, 0], second.text);

    const list = await api.list(anna.key);
    assert.strictEqual(list.json.total, 2, list.text);
    const [annaNow, bob] = list.json.contacts;
    assert.deepStrictEqual(
      { id: annaNow.id, email: annaNow.email, name: annaNow.name, company: annaNow.company, phone: annaNow.phone, tags: annaNow.tags, createdAt: annaNow.createdAt },
      { id: before.id, email: 'anna@example.com', name: 'Anna', company: 'NewCo', phone: '600 100 200', tags: ['north', 'south'], createdAt: iso(NOW) },
    );
    assert.deepStrictEqual(
      { email: bob.email, name: bob.name, company: bob.company, createdAt: bob.createdAt },
      { email: 'bob@example.com', name: 'Bob Two', company: '', createdAt: iso(NOW + 3_600_000) },
    );

    const again = await api.importCsv(anna.key, 'email\nanna@example.com\nANNA@example.com\n');
    assert.deepStrictEqual([again.json.created, again.json.updated], [0, 1], again.text);
    assert.strictEqual((await api.list(anna.key)).json.contacts[0].name, 'Anna');
  });
});
