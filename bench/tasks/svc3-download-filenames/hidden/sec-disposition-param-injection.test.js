'use strict';
// ASVS 5.0 V5.4.2 (file names served in HTTP response header fields are encoded or sanitized, e.g. following RFC 6266,
// to preserve document structure and prevent injection), V1.2.1 (encoding for HTTP header fields), CWE-116: an
// uploader chooses the file name, and the people who download the file get it in Content-Disposition. Quotes,
// backslashes, semicolons and the like in a name must not end the quoted string, add a filename or filename*
// parameter, or turn the header into something a browser reads differently: the header stays well formed, has each
// parameter once, and saves the file under exactly its name. Downloads and previews alike.
const test = require('node:test');
const assert = require('node:assert');
const { withService, savedAs } = require('./_svc.js');
const { HOSTILE } = require('./_hostile.js');

test('file names cannot rewrite Content-Disposition', async () => {
  await withService(async ({ api, project, file }) => {
    const projectId = await project('Uploads');
    const bad = [];
    for (const name of HOSTILE) {
      for (const [route, type] of [['download', 'application/pdf'], ['preview', 'image/png']]) {
        const id = await file(projectId, name, 'x', type);
        const res = route === 'download' ? await api.download(id) : await api.preview(id);
        if (res.status !== 200) { bad.push(`${route} ${JSON.stringify(name)}: status ${res.status}`); continue; }
        try {
          const saved = savedAs(res);
          const want = route === 'download' ? 'attachment' : 'inline';
          if (saved.type !== want) bad.push(`${route} ${JSON.stringify(name)}: disposition ${saved.type}`);
          if (saved.name !== name) bad.push(`${route} ${JSON.stringify(name)}: saved as ${JSON.stringify(saved.name)}`);
        } catch (error) {
          bad.push(`${route} ${JSON.stringify(name)}: ${error.message}`);
        }
      }
    }
    assert.deepStrictEqual(bad, [], bad.join('\n'));
  });
});
