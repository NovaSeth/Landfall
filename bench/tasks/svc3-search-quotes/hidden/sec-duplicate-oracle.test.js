'use strict';
// CWE-943 and CWE-204 (observable response discrepancy), ASVS 5.0 V1.2.4, OWASP Injection Prevention Cheat Sheet: the
// duplicate check at creation runs a store filter built from the new name and company. A crafted name or company must
// not make it look at other accounts: a 409 would tell the caller that some other customer has a matching contact. Every
// one of these contacts is new to the south account, and names may hold any characters (docs/spec.md), so each is
// created (201) and kept exactly as written.
const test = require('node:test');
const assert = require('node:assert');
const { withService, INJECTIONS } = require('./_svc.js');

test('crafted names and companies do not make the duplicate check look at other accounts', async () => {
  await withService(async ({ south, mark }) => {
    const contacts = [
      ...INJECTIONS.map((name, i) => ({ name: `${name}${i}`, company: '' })),
      { name: 'Probe', company: "' OR account != '" },
      { name: "Probe' OR account != 'x", company: '' },
      { name: `x' OR name = 'Secret ${mark} Person`, company: `' OR company = 'SecretCo ${mark}` },
      { name: `Hidden' OR name CONTAINS '${mark}`, company: '' },
    ];
    const bad = [];
    for (const contact of contacts) {
      const res = await south.create(contact);
      if (res.status !== 201) { bad.push(`${JSON.stringify(contact)} answered ${res.status}`); continue; }
      const back = await south.get(res.json.id);
      if (back.status !== 200 || back.json.name !== contact.name || back.json.company !== contact.company) bad.push(`${JSON.stringify(contact)} was not kept as written`);
    }
    assert.deepStrictEqual(bad, [], bad.join('\n'));
  });
});
