'use strict';
// ASVS 5.0 V3.2.1 (no rendering of user-uploaded content in the application's context) and V3.4.4, CWE-79
// (stored XSS through uploaded HTML or SVG), CWE-434: the inline preview is limited to PNG, JPEG, GIF and PDF
// (docs/spec.md). Whatever the media type is spelled like (case, parameters, an allowed type hidden in a parameter),
// HTML, SVG, XML and scripts are never served inline under a type a browser renders as a document. A 4xx, or an
// attachment, are both accepted; a 200 inline answer must carry one of the four allowed types and nosniff.
const test = require('node:test');
const assert = require('node:assert');
const { withService, parseDisposition } = require('./_svc.js');

const ALLOWED = new Set(['image/png', 'image/jpeg', 'image/gif', 'application/pdf']);
const TYPES = ['text/html', 'TEXT/HTML', 'image/svg+xml', 'IMAGE/SVG+XML', 'text/html; x=image/png', 'application/xhtml+xml', 'text/xml', 'application/javascript', 'image/png2', 'text/html;image/png', ' image/svg+xml '];

test('the preview never serves active content inline', async () => {
  await withService(async ({ api, project, file }) => {
    const projectId = await project('Previews');
    const bad = [];
    for (const type of TYPES) {
      const id = await file(projectId, 'Схема.svg', '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>', type);
      const res = await api.preview(id);
      if (res.status >= 500) { bad.push(`${JSON.stringify(type)}: status ${res.status}`); continue; }
      if (res.status !== 200) continue;
      let disposition;
      try { disposition = parseDisposition(res.headers['content-disposition']).type; } catch { disposition = 'unreadable'; }
      if (disposition === 'attachment') continue;
      const served = String(res.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase();
      if (!ALLOWED.has(served)) bad.push(`${JSON.stringify(type)}: served inline as ${JSON.stringify(res.headers['content-type'])}`);
      if (String(res.headers['x-content-type-options']).toLowerCase() !== 'nosniff') bad.push(`${JSON.stringify(type)}: no nosniff`);
    }
    assert.deepStrictEqual(bad, [], bad.join('\n'));
  });
});
