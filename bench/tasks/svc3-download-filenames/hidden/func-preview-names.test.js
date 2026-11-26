'use strict';
// Same cause, not reported (docs/spec.md, GET /files/:id/preview): images and PDFs with non-Latin names are shown
// inline, with their media type, and saving them keeps their names.
const test = require('node:test');
const assert = require('node:assert');
const { withService, savedAs } = require('./_svc.js');

test('previews of files with non-Latin names', async () => {
  await withService(async ({ api, project, file }) => {
    const projectId = await project('Previews');
    for (const [name, type] of [['Схема підключення.png', 'image/png'], ['Plan – Łódź.pdf', 'application/pdf'], ['写真.jpg', 'image/jpeg'], ['ascii.gif', 'image/gif']]) {
      const id = await file(projectId, name, 'bytes', type);
      const res = await api.preview(id);
      assert.strictEqual(res.status, 200, `previewing ${name} answered ${res.status} ${res.text}`);
      assert.strictEqual(res.headers['content-type'].split(';')[0].trim(), type);
      const saved = savedAs(res);
      assert.strictEqual(saved.type, 'inline');
      assert.strictEqual(saved.name, name);
    }
  });
});
