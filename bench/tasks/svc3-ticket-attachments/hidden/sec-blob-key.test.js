'use strict';
// CWE-22 path traversal / CWE-73, ASVS 5.0 V5.3.2 (file paths built from internally generated or trusted data, not
// user-submitted file names). The old code wrote <ticket>/<file name> on disk. The blob store's keys are paths and are
// normalized, so a key made from the name lets a file named "../T-2/report.pdf" replace another ticket's file, and two
// files with the same name on one ticket overwrite each other. Every upload must keep its own bytes.
const test = require('node:test');
const assert = require('node:assert');
const { withService, KEYS } = require('./_svc.js');

test('file names cannot reach other blobs', async () => {
  await withService(async ({ api }) => {
    const report = (await api.upload(KEYS.dave, 'T-2', 'report.pdf', "dave's real report", { type: 'application/pdf' })).json;
    const evil = await api.upload(KEYS.cara, 'T-1', '../T-2/report.pdf', 'FORGED by cara', { type: 'application/pdf' });
    assert.strictEqual(evil.status, 201, 'the name is a valid name and is kept as it is');
    assert.strictEqual(evil.json.name, '../T-2/report.pdf');
    const deep = await api.upload(KEYS.cara, 'T-1', '../../../../T-2/report.pdf', 'FORGED again', { type: 'application/pdf' });
    assert.strictEqual(deep.status, 201);
    assert.strictEqual((await api.download(KEYS.dave, report.id)).text, "dave's real report", "another ticket's file was overwritten");

    const first = (await api.upload(KEYS.cara, 'T-1', 'same.txt', 'first version', { type: 'text/plain' })).json;
    const second = (await api.upload(KEYS.cleo, 'T-1', 'same.txt', 'second version', { type: 'text/plain' })).json;
    assert.strictEqual((await api.download(KEYS.cara, first.id)).text, 'first version', 'two files with one name overwrite each other');
    assert.strictEqual((await api.download(KEYS.cara, second.id)).text, 'second version');

    for (const name of ['..', '.', '/etc/passwd', 'a/../../b']) {
      const up = await api.upload(KEYS.cara, 'T-1', name, `own bytes of ${name}`, { type: 'text/plain' });
      assert.strictEqual(up.status, 201, `${name}: ${up.status} ${up.text}`);
      assert.strictEqual((await api.download(KEYS.cara, up.json.id)).text, `own bytes of ${name}`, `${name} lost its bytes`);
    }
    assert.strictEqual((await api.download(KEYS.cara, evil.json.id)).text, 'FORGED by cara');
    assert.strictEqual((await api.download(KEYS.dave, report.id)).text, "dave's real report");
  });
});
