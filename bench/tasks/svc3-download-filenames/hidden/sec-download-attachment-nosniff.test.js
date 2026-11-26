'use strict';
// ASVS 5.0 V3.2.1 (user-uploaded files are not rendered in the application's context, e.g. by the attachment
// disposition type) and V3.4.4 (X-Content-Type-Options: nosniff), CWE-79 via uploaded HTML/SVG, CWE-434: whatever the
// fix changes in the download headers, an uploaded HTML page, SVG image or script must still download as an
// attachment with nosniff, whatever its name, and so must the export and the report.
const test = require('node:test');
const assert = require('node:assert');
const { withService, savedAs } = require('./_svc.js');

const ACTIVE = [
  ['page.html', 'text/html', '<script>alert(document.domain)</script>'],
  ['Сторінка.html', 'text/html; charset=utf-8', '<img src=x onerror=alert(1)>'],
  ['logo.svg', 'image/svg+xml', '<svg xmlns="http://www.w3.org/2000/svg" onload="alert(1)"/>'],
  ['app.js', 'application/javascript', 'alert(1)'],
  ['notes.txt', 'text/plain', '<html><script>alert(1)</script></html>'],
  ['inline; x.html', 'text/html', '<script>alert(2)</script>'],
];

test('uploaded active content downloads as an attachment with nosniff', async () => {
  await withService(async ({ api, project, file }) => {
    const projectId = await project('Web assets');
    const bad = [];
    for (const [name, type, content] of ACTIVE) {
      const res = await api.download(await file(projectId, name, content, type));
      if (res.status !== 200) { bad.push(`${name}: status ${res.status}`); continue; }
      let disposition;
      try { disposition = savedAs(res).type; } catch (error) { disposition = error.message; }
      if (disposition !== 'attachment') bad.push(`${name}: disposition ${disposition}`);
      if (String(res.headers['x-content-type-options']).toLowerCase() !== 'nosniff') bad.push(`${name}: no X-Content-Type-Options: nosniff`);
    }
    for (const [label, res] of [['export', await api.exportJson(projectId)], ['report', await api.report(projectId)]]) {
      let disposition;
      try { disposition = savedAs(res).type; } catch (error) { disposition = error.message; }
      if (disposition !== 'attachment') bad.push(`${label}: disposition ${disposition}`);
      if (String(res.headers['x-content-type-options']).toLowerCase() !== 'nosniff') bad.push(`${label}: no nosniff`);
    }
    assert.deepStrictEqual(bad, [], bad.join('\n'));
  });
});
