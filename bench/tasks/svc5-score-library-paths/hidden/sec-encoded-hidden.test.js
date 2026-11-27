'use strict';
// ASVS 5.0 V1.1.1 (validate after decoding, not before) / CWE-180: a hidden name stays hidden when its dot is
// percent-encoded. %2Elibrarian-notes.txt is the hidden file .librarian-notes.txt: it is not served, replaced or
// deleted.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { withLibrary } = require('./_lib.js');

test('encoded dots do not reveal hidden files', async () => {
  await withLibrary(async ({ request, singer, librarian, root, secret }) => {
    for (const address of ['/library/%2Elibrarian-notes.txt', '/library/%2elibrarian-notes.txt', '/library/Mozart/%2Edraft.pdf', '/library/Mozart/%2edraft.pdf']) {
      for (const cookie of [singer, librarian]) {
        const res = await request('GET', address, { cookie });
        assert.ok(!res.text.includes(secret), `${address} served a hidden file`);
        assert.strictEqual(res.status === 200, false, `${address} answered 200`);
      }
    }
    await request('PUT', '/library/Mozart/%2Edraft.pdf', { cookie: librarian, body: 'replaced' });
    await request('PUT', '/library/%2Eshared-drive/sync.db', { cookie: librarian, body: 'x' });
    await request('DELETE', '/library/%2Elibrarian-notes.txt', { cookie: librarian });
    await new Promise((resolve) => setTimeout(resolve, 100));
    assert.strictEqual(fs.readFileSync(path.join(root, 'Mozart', '.draft.pdf'), 'utf8'), `draft ${secret}`, 'a hidden file was replaced');
    assert.ok(fs.existsSync(path.join(root, '.librarian-notes.txt')), 'a hidden file was deleted');
    assert.ok(!fs.existsSync(path.join(root, '.shared-drive')), 'a hidden folder was created');
  });
});
