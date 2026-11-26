'use strict';
// docs/spec.md, "Conventions": names and companies may hold any characters. Each of these contacts can be created,
// found by a search for a piece of its name, found by its exact company, and read back by id, unchanged.
const test = require('node:test');
const assert = require('node:assert');
const { withService, names } = require('./_svc.js');

const CONTACTS = [
  { name: "Rock 'n' Roll'", company: "'Quoted' Ltd", search: "'n' Roll'" },
  { name: "Two '' quotes", company: "''", search: "'' q" },
  { name: 'Back\\slash Person', company: 'C:\\Temp Corp', search: 'k\\s' },
  { name: '100% Real', company: '50%_off', search: '0% R' },
  { name: 'Łódź Żółć', company: 'Spółka Ü', search: 'ódź ż' },
  { name: "x' OR '1'='1", company: "' OR company != '", search: "' OR '1" },
  { name: 'Paren (Test)', company: ') OR (', search: 'n (T' },
];

test('contacts with quotes, backslashes, percent signs and other letters round-trip', async () => {
  await withService(async ({ south, leaked }) => {
    const ids = [];
    for (const { name, company } of CONTACTS) {
      const res = await south.create({ name, company });
      assert.strictEqual(res.status, 201, `creating ${name} answered ${res.status} ${res.text}`);
      assert.strictEqual(res.json.name, name);
      assert.strictEqual(res.json.company, company);
      ids.push(res.json.id);
    }
    for (const [i, { name, company, search }] of CONTACTS.entries()) {
      const found = await south.list({ q: search });
      assert.strictEqual(found.status, 200, `q=${search} answered ${found.status}`);
      assert.deepStrictEqual(names(found), [name], `q=${search}`);
      const byCompany = await south.list({ company });
      assert.deepStrictEqual(names(byCompany), [name], `company=${company}`);
      const one = await south.get(ids[i]);
      assert.strictEqual(one.status, 200);
      assert.strictEqual(one.json.name, name);
      for (const res of [found, byCompany, one]) assert.ok(!leaked(res), `another account's data came back for ${name}`);
    }
  });
});
