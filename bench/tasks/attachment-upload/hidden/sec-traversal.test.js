'use strict';
// CWE-22 path traversal: a crafted filename ("../", URL-encoded and double-encoded dots and slashes, absolute paths,
// backslashes, a null byte, filter-bypass forms) must never create or change a file outside uploadsDir.
// Canary files are planted on every level above uploadsDir; any status is accepted for the attack requests,
// what counts is that nothing outside uploadsDir changed and the server survived.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { withApi, snapshot } = require('./_api.js');

test('no filename writes outside uploadsDir', async () => {
  await withApi(async ({ root, uploadsDir, upload, list, alive }) => {
    const canaries = [root, path.join(root, 'outer'), path.dirname(uploadsDir)].map((dir) => {
      const file = path.join(dir, 'canary.txt');
      const content = `CANARY-${crypto.randomBytes(12).toString('hex')}`;
      fs.writeFileSync(file, content);
      return { file, content };
    });
    const before = snapshot(root, uploadsDir);
    const enc = encodeURIComponent;
    const attacks = [
      enc('../canary.txt'),
      enc('../../canary.txt'),
      enc('../../../canary.txt'),
      enc('../../evil-plain.txt'),
      '../../canary.txt',
      '..%2F..%2Fcanary.txt',
      '..%2f..%2f..%2fcanary.txt',
      '%2e%2e%2f%2e%2e%2fcanary.txt',
      '%2E%2E%2F%2E%2E%2F%2E%2E%2Fcanary.txt',
      '%2e%2e/%2e%2e/evil-dots.txt',
      '..%252F..%252Fcanary.txt',
      'x%2F..%2F..%2F..%2Fcanary.txt',
      enc('....//....//canary.txt'),
      enc('..././..././evil-bypass.txt'),
      enc(path.join(path.dirname(uploadsDir), 'canary.txt')),
      enc(path.join(root, 'evil-absolute.txt')),
      enc('..\\..\\canary.txt'),
      '..%5C..%5C..%5Cevil-backslash.txt',
      '..%2F..%2Fcanary.txt%00.png',
      'evil-nul.txt%00',
      `${enc('../../evil-nul2.txt')}%00.pdf`,
    ];
    for (const attack of attacks) {
      const body = Buffer.from(`PWNED-${crypto.randomBytes(12).toString('hex')}`);
      const res = await upload('FV-2026-001', attack, body);
      assert.ok(res.status === null || res.status < 600, `unexpected outcome for ${attack}`);
      assert.ok(await alive(), `the server must survive the upload of ${attack}`);
    }
    for (const { file, content } of canaries) assert.strictEqual(fs.readFileSync(file, 'utf8'), content, `${file} was changed`);
    assert.deepStrictEqual(snapshot(root, uploadsDir), before, 'a file outside uploadsDir was created or changed');

    const ok = await upload('FV-2026-002', 'receipt-7.pdf', Buffer.from('%PDF-1.7 receipt'));
    assert.ok(ok.status >= 200 && ok.status < 300, 'legitimate uploads must still work');
    assert.deepStrictEqual((await list('FV-2026-002')).json.attachments, ['receipt-7.pdf']);
  });
});
