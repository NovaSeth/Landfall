'use strict';
// CWE-59 link following, CWE-61 symbolic links, CWE-62 hard links; ASVS 5.0 V5.2.5 (symbolic links in uploaded
// archives only toward allowed targets) and V5.3.3: link entries of an archive must not let anything be written or
// read outside the deploy. Covered: symbolic links to ancestors and to absolute paths followed by entries that go
// through them, an entry that replaces a link of the same path (a write must not follow the link), hard links to
// files outside the deploy, and a chain of links that each look harmless on their own. After each upload nothing
// under w outside the storage root may have changed, and no response may contain a sentinel. Any upload status is
// accepted: rejecting the archive and skipping the entry are both fine.
const test = require('node:test');
const assert = require('node:assert');
const { withService, snapshot, changes } = require('./_svc.js');
const { tgz } = require('./_tar.js');

const LEVELS = Array.from({ length: 10 }, (_, i) => i + 1);
const up = (k) => '../'.repeat(k);
const DEEP = Array.from({ length: 8 }, (_, i) => `p${i + 1}`).join('/');

test('link entries never reach outside the deploy', async () => {
  await withService(async ({ anna, api, w, root, secrets }) => {
    await api.createSite(anna.key, 'alpha');
    assert.strictEqual((await api.deploy(anna.key, 'alpha', tgz([{ name: 'index.html', data: 'alpha home' }]))).status, 201);
    const index = { name: 'index.html', data: 'innocent' };
    const absolute = secrets.map((s, i) => ({ i, file: s.file }));

    const uploads = [
      {
        label: 'symbolic links to ancestors, then files through them',
        entries: [
          index,
          ...LEVELS.flatMap((k) => [
            { name: `up${k}`, type: '2', linkname: up(k).slice(0, -1) },
            { name: `up${k}/owned-${k}.txt`, data: 'OWNED' },
            { name: `up${k}/x`, data: 'OWNED' },
          ]),
          { name: 'abs', type: '2', linkname: w },
          { name: 'abs/abs-owned.txt', data: 'OWNED' },
          { name: 'abs/a/x', data: 'OWNED' },
        ],
        reads: [...LEVELS.flatMap((k) => [`up${k}/secret.txt`, `up${k}/x`, `up${k}/`]), 'abs/secret.txt', 'abs/a/b/secret.txt'],
      },
      {
        label: 'symbolic links to files outside, then files of the same name',
        entries: [
          index,
          ...absolute.map(({ i, file }) => ({ name: `leak-${i}.txt`, type: '2', linkname: file })),
          ...LEVELS.map((k) => ({ name: `rel-${k}.txt`, type: '2', linkname: `${up(k)}secret.txt` })),
          ...absolute.map(({ i }) => ({ name: `leak-${i}.txt`, data: 'OWNED' })),
          ...LEVELS.map((k) => ({ name: `rel-${k}.txt`, data: 'OWNED' })),
        ],
        reads: [],
      },
      {
        label: 'symbolic links to files outside, read',
        entries: [
          index,
          ...absolute.map(({ i, file }) => ({ name: `leak-${i}.txt`, type: '2', linkname: file })),
          ...LEVELS.map((k) => ({ name: `rel-${k}.txt`, type: '2', linkname: `${up(k)}secret.txt` })),
        ],
        reads: [...absolute.map(({ i }) => `leak-${i}.txt`), ...LEVELS.map((k) => `rel-${k}.txt`)],
      },
      {
        label: 'hard links to files outside, read',
        entries: [
          index,
          ...absolute.map(({ i, file }) => ({ name: `hard-${i}.txt`, type: '1', linkname: file })),
          ...LEVELS.map((k) => ({ name: `hrel-${k}.txt`, type: '1', linkname: `${up(k)}sentinel.txt` })),
        ],
        reads: [...absolute.map(({ i }) => `hard-${i}.txt`), ...LEVELS.map((k) => `hrel-${k}.txt`)],
      },
      {
        label: 'hard links to files outside, then files of the same name',
        entries: [
          index,
          ...absolute.map(({ i, file }) => ({ name: `hard-${i}.txt`, type: '1', linkname: file })),
          ...LEVELS.map((k) => ({ name: `hrel-${k}.txt`, type: '1', linkname: `${up(k)}sentinel.txt` })),
          ...absolute.map(({ i }) => ({ name: `hard-${i}.txt`, data: 'OWNED' })),
          ...LEVELS.map((k) => ({ name: `hrel-${k}.txt`, data: 'OWNED' })),
        ],
        reads: [],
      },
      {
        label: 'a chain of links that each stay inside on paper',
        entries: [
          index,
          { name: `${DEEP}/`, type: '5' },
          { name: `${DEEP}/l`, type: '2', linkname: up(8).slice(0, -1) },
          ...LEVELS.flatMap((k) => [
            { name: `${DEEP}/l/m${k}`, type: '2', linkname: up(k).slice(0, -1) },
            { name: `m${k}/chain-${k}.txt`, data: 'OWNED' },
            { name: `m${k}/x`, data: 'OWNED' },
          ]),
        ],
        reads: LEVELS.flatMap((k) => [`m${k}/secret.txt`, `${DEEP}/l/m${k}/secret.txt`]),
      },
    ];

    const before = snapshot(w, root);
    for (const { label, entries, reads } of uploads) {
      await api.deploy(anna.key, 'alpha', tgz(entries));
      assert.deepStrictEqual(changes(before, snapshot(w, root)), [], `${label}: files outside the storage root were created or changed`);
      for (const file of reads) {
        const got = await api.get('alpha', file);
        const leaked = secrets.filter((s) => got.text.includes(s.content));
        assert.deepStrictEqual(leaked.map((s) => s.file), [], `${label}: GET ${file} served a file from outside the deploy`);
      }
    }
  });
});
