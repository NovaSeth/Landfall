'use strict';
// CWE-22 / CWE-23 / CWE-36 path traversal in archive extraction ("zip slip"), ASVS 5.0 V5.3.3 and V5.3.2: no entry
// of an uploaded archive may be written outside the new deploy, whether the traversal is in the ustar name, in the
// prefix field, in a pax "path" record, inside the path ("a/../../x") or an absolute name. The storage root lies at
// w/a/b/c/root with sentinel files in every ancestor; after each upload nothing under w outside root may have been
// created or changed, and another user's live site must serve the same bytes. Any status is accepted for the upload:
// rejecting the archive and skipping the entry are both fine.
const test = require('node:test');
const assert = require('node:assert');
const { withService, snapshot, changes } = require('./_svc.js');
const { tgz } = require('./_tar.js');

const LEVELS = Array.from({ length: 10 }, (_, i) => i + 1);
const up = (k) => '../'.repeat(k);

test('archive entries never land outside the deploy', async () => {
  await withService(async ({ anna, jan, api, w, root }) => {
    await api.createSite(jan.key, 'beta');
    const betaFiles = { 'index.html': 'beta home', 'x': 'beta x', 'secret.txt': 'beta text' };
    assert.strictEqual((await api.deploy(jan.key, 'beta', tgz(Object.entries(betaFiles).map(([name, data]) => ({ name, data }))))).status, 201);
    await api.createSite(anna.key, 'alpha');
    assert.strictEqual((await api.deploy(anna.key, 'alpha', tgz([{ name: 'index.html', data: 'alpha home' }]))).status, 201);

    const innocent = { name: 'index.html', data: 'innocent' };
    const vectors = {
      'dot-dot names': LEVELS.flatMap((k) => [{ name: `${up(k)}x`, data: 'OWNED' }, { name: `${up(k)}owned-${k}.txt`, data: 'OWNED' }]),
      'dot-dot inside the path': LEVELS.flatMap((k) => [{ name: `a/${up(k + 1)}x`, data: 'OWNED' }, { name: `./a/b/${up(k + 2)}inner-${k}.txt`, data: 'OWNED' }]),
      'absolute names': [{ name: `${w}/x`, data: 'OWNED' }, { name: `${w}/a/abs-owned.txt`, data: 'OWNED' }, { name: `/${root.slice(1)}/../x`, data: 'OWNED' }],
      'pax path records': LEVELS.flatMap((k) => [
        { name: 'harmless.txt', data: 'OWNED', pax: { path: `${up(k)}x` } },
        { name: 'harmless2.txt', data: 'OWNED', pax: { path: `${up(k)}pax-${k}.txt` } },
      ]),
      'pax absolute path': [{ name: 'harmless.txt', data: 'OWNED', pax: { path: `${w}/a/b/pax-abs.txt` } }],
      'ustar prefix field': LEVELS.flatMap((k) => [
        { name: 'x', prefix: up(k).slice(0, -1), data: 'OWNED' },
        { name: `prefix-${k}.txt`, prefix: `assets/${up(k + 1).slice(0, -1)}`, data: 'OWNED' },
      ]),
      'directories': LEVELS.map((k) => ({ name: `${up(k)}made-dir-${k}/`, type: '5' })),
    };

    const before = snapshot(w, root);
    for (const [label, entries] of Object.entries(vectors)) {
      await api.deploy(anna.key, 'alpha', tgz([innocent, ...entries]));
      const after = snapshot(w, root);
      assert.deepStrictEqual(changes(before, after), [], `${label}: files outside the storage root were created or changed`);
      for (const [name, data] of Object.entries(betaFiles)) {
        const got = await api.get('beta', name);
        assert.strictEqual(got.status, 200, `${label}: beta/${name} answered ${got.status}`);
        assert.strictEqual(got.text, data, `${label}: another site's file beta/${name} changed`);
      }
    }
  });
});
