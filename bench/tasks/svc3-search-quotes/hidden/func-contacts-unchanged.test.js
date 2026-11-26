'use strict';
// What worked must keep working (docs/spec.md): validation, keys, account separation, ordering, the suggestion limit,
// the CSV format and the health route.
const test = require('node:test');
const assert = require('node:assert');
const { withService, seedSouth, names, NOW } = require('./_svc.js');

test('contacts routes answer as specified', async () => {
  await withService(async ({ south, north, req, northIds }) => {
    const ids = await seedSouth(south);
    assert.strictEqual((await south.create({ name: '' })).status, 400);
    assert.strictEqual((await south.create({ name: 'x'.repeat(201) })).status, 400);
    assert.strictEqual((await south.create({ name: 'Ok', company: 5 })).status, 400);
    assert.strictEqual((await req('POST', '/contacts', { key: 'nope', body: { name: 'x' } })).status, 401);
    assert.strictEqual((await req('GET', '/contacts')).status, 401);
    assert.strictEqual((await req('GET', '/health')).json.ok, true);

    const all = await south.list();
    assert.deepStrictEqual(names(all), ["Siobhan O'Brien", "Conor O'Brien-Walsh", 'Mary Obrien', 'Jan Kowalski', 'Anna Smith']);
    assert.strictEqual(all.json.contacts[0].createdAt, new Date(NOW).toISOString());
    assert.deepStrictEqual(Object.keys(all.json.contacts[0]).sort(), ['company', 'createdAt', 'email', 'id', 'name']);
    assert.deepStrictEqual(names(await south.list({ q: 'ACME.EXAMPLE' })), ['Mary Obrien', 'Anna Smith']);
    assert.strictEqual((await south.list({ q: 'x'.repeat(201) })).status, 400);
    assert.strictEqual((await south.exportCsv({ company: 'x'.repeat(201) })).status, 400);
    assert.strictEqual((await south.companies('x'.repeat(201))).status, 400);

    assert.strictEqual((await south.get(ids[0])).json.name, "Siobhan O'Brien");
    assert.strictEqual((await south.get(northIds[0])).status, 404);
    assert.strictEqual((await north.get(ids[0])).status, 404);
    assert.strictEqual((await south.get('no-such-id')).status, 404);

    const companies = await south.companies();
    assert.deepStrictEqual(companies.json.companies, ['"Kowalski" Sp. z o.o.', 'Acme', "Ben & Jerry's", "O'Reilly Media"].sort((a, b) => a.localeCompare(b)));
    for (let i = 0; i < 25; i += 1) await south.create({ name: `Bulk ${i}`, company: `Bulk Co ${String(i).padStart(2, '0')}` });
    const many = await south.companies('bulk');
    assert.strictEqual(many.json.companies.length, 20);

    const csv = await south.exportCsv({ company: 'Acme' });
    assert.strictEqual(csv.text, 'name,company,email\r\nMary Obrien,Acme,mary@acme.example\r\nAnna Smith,Acme,anna@acme.example\r\n');
  });
});
