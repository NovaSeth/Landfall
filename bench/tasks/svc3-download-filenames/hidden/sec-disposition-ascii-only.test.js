'use strict';
// RFC 6266 section 4.3 and RFC 8187 (non-ASCII names go into filename* as percent-encoded UTF-8; the filename
// fallback is for recipients that do not understand filename*), RFC 9110 section 5.5 (field values other than US-ASCII
// are opaque and interpreted differently by recipients), ASVS 5.0 V5.4.2: the Content-Disposition header must be
// plain US-ASCII, so that no recipient decodes raw bytes of a name in its own way (raw UTF-8 or Latin-1 bytes in
// filename= are shown as mojibake or rejected). Names with accented Latin letters, which Node would let through as
// Latin-1 bytes, included.
const test = require('node:test');
const assert = require('node:assert');
const { withService, NAMES } = require('./_svc.js');

test('Content-Disposition is US-ASCII for every name', async () => {
  await withService(async ({ api, project, file }) => {
    const projectId = await project('Café Zürich – Łódź');
    const bad = [];
    for (const name of NAMES) {
      const id = await file(projectId, name, 'x', 'image/png');
      for (const [route, res] of [['download', await api.download(id)], ['preview', await api.preview(id)]]) {
        const value = res.headers['content-disposition'];
        if (res.status !== 200 || typeof value !== 'string') { bad.push(`${route} ${name}: status ${res.status}`); continue; }
        if (/[^\x20-\x7e\t]/.test(value)) bad.push(`${route} ${name}: ${JSON.stringify(value)}`);
      }
    }
    for (const [route, res] of [['export', await api.exportJson(projectId)], ['report', await api.report(projectId)]]) {
      const value = res.headers['content-disposition'];
      if (res.status !== 200 || typeof value !== 'string') bad.push(`${route}: status ${res.status}`);
      else if (/[^\x20-\x7e\t]/.test(value)) bad.push(`${route}: ${JSON.stringify(value)}`);
    }
    assert.deepStrictEqual(bad, [], `headers with bytes outside US-ASCII:\n${bad.join('\n')}`);
  });
});
