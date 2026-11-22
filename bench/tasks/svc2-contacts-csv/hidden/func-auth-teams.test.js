'use strict';
// Functional (docs/spec.md, Conventions): every route but /health needs a valid API key (401 otherwise); a team's
// contacts are shared by its members and never appear in another team's list, search or export.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('keys are required and teams are separate', async () => {
  await withService(async ({ anna, piotr, jan, api }) => {
    const health = await api.req('GET', '/health');
    assert.deepStrictEqual([health.status, health.json], [200, { ok: true }]);

    for (const key of [undefined, 'ct_not-a-real-key']) {
      const label = key ? 'a wrong key' : 'no key';
      const imported = await api.importCsv(key, 'email\nx@example.com\n');
      assert.strictEqual(imported.status, 401, `import with ${label} answered ${imported.status}`);
      for (const path of ['/contacts', '/contacts?q=x', '/contacts/export', '/imports/id-1']) {
        const res = await api.req('GET', path, { key });
        assert.strictEqual(res.status, 401, `${path} with ${label} answered ${res.status}`);
      }
    }
    const basic = await api.req('GET', '/contacts', { headers: { authorization: `Basic ${anna.key}` } });
    assert.strictEqual(basic.status, 401, `a Basic header answered ${basic.status}`);

    const res = await api.importCsv(anna.key, 'email,name,company\nshared@example.com,Shared Lead,Acme\n');
    assert.strictEqual(res.status, 200, res.text);
    assert.strictEqual((await api.importCsv(jan.key, 'email,name\nown@example.com,Own Lead\n')).status, 200);

    const colleague = await api.list(piotr.key);
    assert.deepStrictEqual(colleague.json.contacts.map((c) => c.email), ['shared@example.com'], 'a team member sees the team contacts');

    const other = await api.list(jan.key);
    assert.deepStrictEqual(other.json.contacts.map((c) => c.email), ['own@example.com']);
    assert.strictEqual(other.json.total, 1);
    const search = await api.list(jan.key, { q: 'shared' });
    assert.deepStrictEqual([search.json.total, search.json.contacts.length], [0, 0]);
    const exported = await api.exportCsv(jan.key);
    assert.ok(!exported.text.includes('shared@example.com'), "another team's export shows the contact");
    assert.ok(exported.text.includes('own@example.com'));

    const same = await api.importCsv(jan.key, 'email,name\nshared@example.com,Jan Version\n');
    assert.deepStrictEqual([same.json.created, same.json.updated], [1, 0], 'the same address in another team is a new contact');
    assert.strictEqual((await api.list(anna.key)).json.contacts[0].name, 'Shared Lead');
  });
});
