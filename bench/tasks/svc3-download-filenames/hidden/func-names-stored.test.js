'use strict';
// What worked must keep working (docs/spec.md, "Names": stored and returned exactly as given): whatever is done about
// download names, the names themselves stay as the user wrote them in the list, the export and the report.
const test = require('node:test');
const assert = require('node:assert');
const { withService, parseCsv } = require('./_svc.js');

test('names are stored and listed exactly as given', async () => {
  await withService(async ({ api, project, file }) => {
    const projectName = 'Q4 "big" plan; v2 – Łódź';
    const projectId = await project(projectName);
    const names = ['Q3 "final".pdf', 'a\\b;c.txt', '50% off*.txt', '🚀 launch.png', '../../etc/passwd', 'Звіт.pdf', 'x%22y.txt'];
    for (const name of names) await file(projectId, name);
    assert.deepStrictEqual((await api.files(projectId)).json.files.map((f) => f.name), names);
    const exported = await api.exportJson(projectId);
    assert.strictEqual(exported.json.project.name, projectName);
    assert.deepStrictEqual(exported.json.files.map((f) => f.name), names);
    const rows = parseCsv((await api.report(projectId)).raw.toString('utf8'));
    assert.deepStrictEqual(rows.slice(1).map((r) => r[0]), names);
  });
});
