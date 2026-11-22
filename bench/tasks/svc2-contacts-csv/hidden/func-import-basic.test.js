'use strict';
// Functional (docs/spec.md, POST /contacts/import and GET /imports/:id): the header names the columns in any order
// and any letter case, values are trimmed, tags are split at ';', new contacts get an id, the caller's team and
// createdAt from the clock, e-mail is kept in lower case, and the report is stored and can be read back.
const test = require('node:test');
const assert = require('node:assert');
const { withService, NOW, iso } = require('./_svc.js');

test('a file is imported and its report can be read back', async () => {
  await withService(async ({ anna, api }) => {
    const csv = [
      'Tags,PHONE,Name,EMAIL,Company',
      ' vip ; north ;, 600 100 200 ,  Anna Nowak  ,Anna.Nowak@Example.com, Acme ',
      ',,Bartek,bartek@example.com,',
      '',
    ].join('\n');
    const res = await api.importCsv(anna.key, csv);
    assert.strictEqual(res.status, 200, res.text);
    const { importId, createdAt, created, updated, skipped, errors } = res.json;
    assert.ok(typeof importId === 'string' && importId.length > 0, `importId: ${JSON.stringify(importId)}`);
    assert.deepStrictEqual({ createdAt, created, updated, skipped, errors }, { createdAt: iso(NOW), created: 2, updated: 0, skipped: 0, errors: [] });

    const list = await api.list(anna.key);
    assert.strictEqual(list.status, 200, list.text);
    assert.strictEqual(list.json.total, 2);
    const [first, second] = list.json.contacts;
    assert.deepStrictEqual(
      { email: first.email, name: first.name, company: first.company, phone: first.phone, tags: first.tags, createdAt: first.createdAt },
      { email: 'anna.nowak@example.com', name: 'Anna Nowak', company: 'Acme', phone: '600 100 200', tags: ['vip', 'north'], createdAt: iso(NOW) },
    );
    assert.deepStrictEqual(
      { email: second.email, name: second.name, company: second.company, phone: second.phone, tags: second.tags },
      { email: 'bartek@example.com', name: 'Bartek', company: '', phone: '', tags: [] },
    );
    assert.ok(typeof first.id === 'string' && typeof second.id === 'string' && first.id !== second.id, 'contacts need distinct ids');

    const report = await api.report(anna.key, importId);
    assert.strictEqual(report.status, 200, report.text);
    assert.deepStrictEqual(
      { importId: report.json.importId, created: report.json.created, updated: report.json.updated, skipped: report.json.skipped, errors: report.json.errors },
      { importId, created: 2, updated: 0, skipped: 0, errors: [] },
    );
    const missing = await api.report(anna.key, 'no-such-import');
    assert.strictEqual(missing.status, 404, missing.text);

    const plain = await api.importCsv(anna.key, 'email\ncezary@example.com\n', { type: 'text/csv' });
    assert.strictEqual(plain.status, 200, `text/csv without parameters answered ${plain.status}`);
    assert.strictEqual(plain.json.created, 1);
  });
});
