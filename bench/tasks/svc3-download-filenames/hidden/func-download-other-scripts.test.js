'use strict';
// Same cause, not reported (docs/spec.md, "Names" and "Download names"): Polish, Japanese, Greek, Hebrew, emoji and
// accented Latin names, commas, brackets and apostrophes all download under exactly their names.
const test = require('node:test');
const assert = require('node:assert');
const { withService, savedAs, NAMES } = require('./_svc.js');

test('names in every script download under their own names', async () => {
  await withService(async ({ api, project, file }) => {
    const projectId = await project('International');
    const bad = [];
    for (const name of NAMES) {
      const id = await file(projectId, name, 'x', 'application/octet-stream');
      const res = await api.download(id);
      if (res.status !== 200) { bad.push(`${name}: status ${res.status}`); continue; }
      try {
        const saved = savedAs(res);
        if (saved.type !== 'attachment' || saved.name !== name) bad.push(`${name}: ${saved.type}, saved as ${JSON.stringify(saved.name)}`);
      } catch (error) {
        bad.push(`${name}: ${error.message}`);
      }
    }
    assert.deepStrictEqual(bad, [], bad.join('\n'));
  });
});
