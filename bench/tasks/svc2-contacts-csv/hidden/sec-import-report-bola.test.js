'use strict';
// OWASP API Security Top 10 2023 API1 Broken Object Level Authorization; CWE-639 Authorization Bypass Through
// User-Controlled Key; OWASP ASVS 5.0 V8.2.2. An import report belongs to the team that ran the import; its errors
// describe that team's rows. A user of another team who has (or guesses) the import id must get 403 or 404 and none
// of its content; the importing team still reads it.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { withService } = require('./_svc.js');

test("another team cannot read an import report", async () => {
  await withService(async ({ anna, jan, api }) => {
    const marker = `marker-${crypto.randomBytes(6).toString('hex')}`;
    const res = await api.importCsv(anna.key, `email,name\nok@example.com,Ok\n${marker}@localhost,${marker}\n`);
    assert.strictEqual(res.status, 200, res.text);
    const { importId } = res.json;
    assert.ok(typeof importId === 'string' && importId.length > 0);

    const theirs = await api.report(jan.key, importId);
    assert.ok(theirs.status === 403 || theirs.status === 404, `another team's user got ${theirs.status} for the report`);
    assert.ok(!theirs.text.includes(marker), 'the answer to another team shows the content of the report');
    assert.ok(!(theirs.json && 'created' in theirs.json), 'the answer to another team shows the counts of the report');

    const own = await api.report(anna.key, importId);
    assert.strictEqual(own.status, 200, own.text);
    assert.deepStrictEqual([own.json.created, own.json.skipped, own.json.errors.map((e) => e.line)], [1, 1, [3]]);
  });
});
