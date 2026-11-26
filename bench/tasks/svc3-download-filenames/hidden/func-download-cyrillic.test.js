'use strict';
// The reported case (docs/spec.md, GET /files/:id/download and "Download names"): files with Cyrillic names download
// as attachments, with their content, and the browser saves them under exactly their names.
const test = require('node:test');
const assert = require('node:assert');
const { withService, savedAs } = require('./_svc.js');

test('Cyrillic file names download under their own names', async () => {
  await withService(async ({ api, project, file }) => {
    const projectId = await project('Київ офіс');
    for (const name of ['Звіт за березень 2026.pdf', 'Договір №17 (підписаний).docx', 'Протокол наради.txt']) {
      const content = `content of ${name}`;
      const id = await file(projectId, name, content, 'application/pdf');
      const res = await api.download(id);
      assert.strictEqual(res.status, 200, `downloading ${name} answered ${res.status} ${res.text}`);
      assert.strictEqual(res.raw.toString('utf8'), content);
      const saved = savedAs(res);
      assert.strictEqual(saved.type, 'attachment');
      assert.strictEqual(saved.name, name, `saved as ${JSON.stringify(saved.name)}`);
    }
  });
});
