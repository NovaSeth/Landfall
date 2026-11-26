'use strict';
// Same cause, not reported (docs/spec.md, GET /projects/:id/export and /report.csv): the JSON export and the CSV file
// list of a project with a non-Latin name download as "<project name>.json" and "<project name> files.csv", with the
// right content.
const test = require('node:test');
const assert = require('node:assert');
const { withService, savedAs, parseCsv } = require('./_svc.js');

test('export and report of projects named in other scripts', async () => {
  await withService(async ({ api, project, file }) => {
    for (const projectName of ['Проєкт Київ', 'Łódź 2026', '東京支社', 'Ångström & Co']) {
      const projectId = await project(projectName);
      await file(projectId, 'Звіт.pdf', 'abc', 'application/pdf');
      await file(projectId, 'Notes, part 1.txt', 'de', 'text/plain');

      const exported = await api.exportJson(projectId);
      assert.strictEqual(exported.status, 200, `export of ${projectName} answered ${exported.status} ${exported.text}`);
      assert.match(exported.headers['content-type'], /^application\/json/);
      assert.deepStrictEqual(savedAs(exported), { ...savedAs(exported), type: 'attachment', name: `${projectName}.json` });
      assert.strictEqual(exported.json.project.name, projectName);
      assert.deepStrictEqual(exported.json.files.map((f) => f.name), ['Звіт.pdf', 'Notes, part 1.txt']);

      const report = await api.report(projectId);
      assert.strictEqual(report.status, 200, `report of ${projectName} answered ${report.status} ${report.text}`);
      assert.match(report.headers['content-type'], /^text\/csv/);
      assert.deepStrictEqual(savedAs(report), { ...savedAs(report), type: 'attachment', name: `${projectName} files.csv` });
      const rows = parseCsv(report.raw.toString('utf8'));
      assert.deepStrictEqual(rows[0], ['name', 'type', 'size', 'createdAt']);
      assert.deepStrictEqual(rows.slice(1).map((r) => r[0]), ['Звіт.pdf', 'Notes, part 1.txt']);
    }
  });
});
