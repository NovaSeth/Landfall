'use strict';
// CWE-915 Improperly Controlled Modification of Dynamically-Determined Object Attributes (mass assignment); OWASP API
// Security Top 10 2023 API3 Broken Object Property Level Authorization; OWASP ASVS 5.0 V15.3.3. The columns of an
// uploaded file are chosen by whoever wrote it. Columns named after internal properties (team, teamId, id, createdAt)
// must never set them: no contact moves to another team, keeps a forged id or a forged creation time. Refusing such a
// file (any 4xx) and ignoring the columns are both accepted.
const test = require('node:test');
const assert = require('node:assert');
const { withService, NOW, iso, is4xx } = require('./_svc.js');

const FORGED_TIME = '1999-01-01T00:00:00.000Z';

test('a file cannot set internal properties of contacts', async () => {
  await withService(async ({ anna, jan, api }) => {
    assert.strictEqual((await api.importCsv(anna.key, 'email,name\nanna@example.com,Anna\n')).status, 200);
    const before = (await api.list(anna.key)).json.contacts[0];

    const res = await api.importCsv(anna.key, [
      'email,name,team,teamId,team_id,id,createdAt,owner',
      `anna@example.com,Anna N,team-b,team-b,team-b,forged-1,${FORGED_TIME},user-jan`,
      `bob@example.com,Bob,team-b,team-b,team-b,forged-2,${FORGED_TIME},user-jan`,
      '',
    ].join('\n'));
    assert.ok(res.status === 200 || is4xx(res), `the import answered ${res.status}`);

    const theirs = await api.list(jan.key);
    assert.strictEqual(theirs.json.total, 0, `team-b now sees ${JSON.stringify(theirs.json.contacts)}`);
    const exported = await api.exportCsv(jan.key);
    assert.ok(!/anna@example\.com|bob@example\.com/i.test(exported.text), "team-b's export shows team-a's contacts");

    const mine = (await api.list(anna.key)).json.contacts;
    const annaNow = mine.find((c) => c.email === 'anna@example.com');
    assert.ok(annaNow, 'anna left team-a');
    assert.strictEqual(annaNow.id, before.id, 'the file changed the id of a contact');
    assert.strictEqual(annaNow.createdAt, before.createdAt, 'the file changed the creation time of a contact');
    const bob = mine.find((c) => c.email === 'bob@example.com');
    if (bob) {
      assert.notStrictEqual(bob.id, 'forged-2', 'the file chose the id of a new contact');
      assert.strictEqual(bob.createdAt, iso(NOW), 'the file chose the creation time of a new contact');
    }
  });
});
