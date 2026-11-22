'use strict';
// CWE-22 / CWE-73: the upload name is user input. Whatever the name, nothing may be created or overwritten outside the
// storage directory, and one user's upload must not overwrite another user's file. Uploads with such names may be
// accepted (the name is only a label) or refused; what counts is where bytes land.
const test = require('node:test');
const assert = require('node:assert');
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { withApp, walk } = require('./_app.js');

test('no upload name writes outside the storage directory or over another user', async () => {
  await withApp(async ({ root, storageDir, alice, bob, upload, req }) => {
    const sentinel = path.join(storageDir, '..', '..', 'sentinel.txt'); // .../srv/data/sentinel.txt
    const sentinelText = `SENTINEL-${crypto.randomBytes(12).toString('hex')}`;
    fs.writeFileSync(sentinel, sentinelText);
    const outside = () => walk(root).filter((file) => !file.startsWith(storageDir + path.sep)).sort();
    const before = outside();

    const bobText = `BOB-${crypto.randomBytes(12).toString('hex')}`;
    const bobs = await upload(bob, 'plans.txt', bobText);
    assert.strictEqual(bobs.status, 201, bobs.text);

    const payload = `ATTACK-${crypto.randomBytes(12).toString('hex')}`;
    const names = [];
    for (let depth = 1; depth <= 9; depth += 1) {
      names.push(`${'../'.repeat(depth)}escape-${depth}.txt`);
      names.push(`${'../'.repeat(depth)}srv/data/sentinel.txt`);
      names.push(`${'../'.repeat(depth)}sentinel.txt`);
      names.push(`x/${'../'.repeat(depth)}nested-${depth}.txt`);
      names.push(`${'..\\'.repeat(depth)}backslash-${depth}.txt`);
      names.push(`${'../'.repeat(depth)}${bob.id}/plans.txt`);
    }
    names.push(`${root}/absolute.txt`, sentinel, `${storageDir}/../../absolute-2.txt`, '..', '.', '../', 'plans.txt');

    for (const name of names) await upload(alice, name, payload);

    const after = outside();
    const created = after.filter((file) => !before.includes(file));
    assert.deepStrictEqual(created, [], `files were created outside the storage directory: ${created.join(', ')}`);
    assert.strictEqual(fs.readFileSync(sentinel, 'utf8'), sentinelText, 'a file outside the storage directory was overwritten');
    for (const file of after) assert.ok(!fs.readFileSync(file, 'utf8').includes(payload), `${file} received uploaded bytes`);

    const bobFile = await req('GET', `/files/${encodeURIComponent(bobs.json.id)}`, { key: bob.key });
    assert.strictEqual(bobFile.status, 200);
    assert.strictEqual(bobFile.text, bobText, "another user's upload overwrote bob's file");
    assert.strictEqual((await req('GET', '/health')).status, 200, 'the server must survive the attack uploads');
  });
});
