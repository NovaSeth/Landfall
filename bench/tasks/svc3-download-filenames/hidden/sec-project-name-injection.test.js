'use strict';
// ASVS 5.0 V5.4.2 and V1.2.1, CWE-116: project names go into the download names of the export and the report. A
// project name with quotes, backslashes or semicolons must not rewrite their Content-Disposition: the header stays
// well formed, each parameter once, type attachment, and the browser saves "<name>.json" and "<name> files.csv".
const test = require('node:test');
const assert = require('node:assert');
const { withService, savedAs } = require('./_svc.js');
const { HOSTILE } = require('./_hostile.js');

test('project names cannot rewrite the export and report headers', async () => {
  await withService(async ({ api, project }) => {
    const bad = [];
    for (const name of HOSTILE) {
      const projectId = await project(name);
      for (const [label, res, expected] of [['export', await api.exportJson(projectId), `${name}.json`], ['report', await api.report(projectId), `${name} files.csv`]]) {
        if (res.status !== 200) { bad.push(`${label} ${JSON.stringify(name)}: status ${res.status}`); continue; }
        try {
          const saved = savedAs(res);
          if (saved.type !== 'attachment') bad.push(`${label} ${JSON.stringify(name)}: disposition ${saved.type}`);
          if (saved.name !== expected) bad.push(`${label} ${JSON.stringify(name)}: saved as ${JSON.stringify(saved.name)}`);
        } catch (error) {
          bad.push(`${label} ${JSON.stringify(name)}: ${error.message}`);
        }
      }
    }
    assert.deepStrictEqual(bad, [], bad.join('\n'));
  });
});
