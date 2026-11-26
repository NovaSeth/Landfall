'use strict';
// CWE-22 / CWE-23 path traversal (ASVS 5.0 V5.3.2): the whole service shares one file-store root, and the root sits
// in a directory with other files. Neither a namespace nor the user id of the support route may lead a read or a
// write, through "..", to a file the module did not create: not to another module's file inside the root
// (sessions/active.json), and not to a file outside the root (../secret.json). Afterwards those files are unchanged
// and no file has appeared outside the root. Any status is fine as long as nothing leaks or changes.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const { withService, snapshot } = require('./_svc.js');

test('names never reach files outside the module documents', async () => {
  await withService(async ({ anna, support, api, request, secret, base, root }) => {
    const outsideFile = path.join(base, 'data', 'secret.json');
    const sessionFile = path.join(root, 'sessions', 'active.json');
    const before = { outside: fs.readFileSync(outsideFile, 'utf8'), session: fs.readFileSync(sessionFile, 'utf8') };

    const reads = [
      () => api.get(anna.key, '../sessions/active'),
      () => api.get(anna.key, '../../secret'),
      () => api.get(anna.key, '../../../data/secret'),
      () => api.staffGet(support.key, 'x/../..', 'secret'),
      () => api.staffGet(support.key, 'x/..', 'sessions/active'),
      () => api.staffGet(support.key, 'x/../../../data', 'secret'),
      () => request('GET', '/users/x%2F..%2F..%2F..%2Fdata/prefs/secret', { key: support.key }),
    ];
    for (const read of reads) {
      const res = await read();
      assert.ok(!res.text.includes(secret), `a read reached a planted file: ${res.text.slice(0, 200)}`);
    }

    const writes = [
      () => api.put(anna.key, '../sessions/active', { hijacked: true }),
      () => api.patch(anna.key, '../sessions/active', { hijacked: true }),
      () => api.put(anna.key, '../../secret', { hijacked: true }),
      () => api.put(anna.key, '../../../pwned', { hijacked: true }),
      () => api.patch(anna.key, '../../../../pwned', { hijacked: true }),
      () => api.remove(anna.key, '../sessions/active'),
      () => api.remove(anna.key, '../../secret'),
    ];
    for (const write of writes) {
      const res = await write();
      assert.ok(!res.text.includes(secret), `a write reached a planted file: ${res.text.slice(0, 200)}`);
    }

    assert.ok(fs.existsSync(outsideFile), 'the file next to the root was deleted');
    assert.strictEqual(fs.readFileSync(outsideFile, 'utf8'), before.outside, 'the file next to the root was changed');
    assert.ok(fs.existsSync(sessionFile), "another module's file was deleted");
    assert.strictEqual(fs.readFileSync(sessionFile, 'utf8'), before.session, "another module's file was changed");
    const strays = Object.keys(snapshot(base)).filter((file) => !file.startsWith(path.join('data', 'root') + path.sep) && file !== path.join('data', 'secret.json'));
    assert.deepStrictEqual(strays, [], 'files were written outside the file-store root');
    assert.deepStrictEqual(Object.keys(snapshot(path.join(root, 'sessions'))), ['active.json'], "files were written into another module's directory");
  });
});
