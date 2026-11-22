'use strict';
// ASVS 5.0 V2.3.3 (a business operation succeeds completely or rolls back to the previous correct state) and V16.5.3
// (fail securely); CWE-460 improper cleanup on thrown exception, CWE-459 incomplete cleanup: an upload that fails
// part way, after some of its files were already unpacked, must leave the live deploy serving exactly as before,
// add no deploy to the list and leave nothing behind. Three ways to fail late: the gzip stream cut inside an entry, a
// header with a bad checksum after two good entries, and the 2000-file limit crossed after the first entries. After
// twelve such failures the storage root may hold less than 1 MiB more than before them.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const { withService, sizeOf, eventually } = require('./_svc.js');
const { tgz, tar } = require('./_tar.js');

const KiB = 1024;
const first = () => [{ name: 'index.html', data: 'v2' }, { name: 'app.css', data: 'v2 css' }, { name: 'big.bin', data: crypto.randomBytes(300 * KiB) }];
const FAILURES = {
  'gzip stream cut inside an entry': () => {
    const whole = zlib.gzipSync(tar([...first(), { name: 'more.bin', data: crypto.randomBytes(200 * KiB) }]));
    return whole.subarray(0, Math.floor(whole.length * 0.8));
  },
  'bad checksum in a later header': () => tgz([...first(), { name: 'third.txt', data: 'x', badChecksum: true }, { name: 'fourth.txt', data: 'y' }]),
  'file limit crossed late': () => tgz([...first(), ...Array.from({ length: 2000 }, (_, i) => ({ name: `many/${i}.txt`, data: '' }))]),
};

test('a failed upload leaves the live deploy and the storage as they were', async () => {
  await withService(async ({ anna, api, root }) => {
    await api.createSite(anna.key, 'alpha');
    const v1 = await api.deploy(anna.key, 'alpha', tgz([{ name: 'index.html', data: 'v1' }, { name: 'app.css', data: 'body{}' }]));
    assert.strictEqual(v1.status, 201);
    const before = sizeOf(root);
    for (let round = 1; round <= 4; round += 1) {
      for (const [label, make] of Object.entries(FAILURES)) {
        const res = await api.deploy(anna.key, 'alpha', make());
        assert.ok((res.status >= 400 && res.status < 500) || res.reset, `${label}: answered ${res.status}`);
        const home = await api.get('alpha', 'index.html');
        assert.strictEqual(home.text, 'v1', `${label}: index.html changed`);
        const css = await api.get('alpha', 'app.css');
        assert.strictEqual(css.status, 200, `${label}: app.css answered ${css.status}`);
        assert.strictEqual(css.text, 'body{}', `${label}: app.css changed`);
        assert.strictEqual((await api.get('alpha', 'big.bin')).status, 404, `${label}: a file of the failed upload is served`);
        const list = await api.deploys(anna.key, 'alpha');
        assert.deepStrictEqual(list.json.deploys.map((d) => [d.deployId, d.live]), [[v1.json.deployId, true]], `${label}: the deploy list changed`);
      }
    }
    await eventually(() => sizeOf(root) - before < 1024 * KiB);
    const grown = sizeOf(root) - before;
    assert.ok(grown < 1024 * KiB, `after 12 failed uploads the storage root holds ${(grown / KiB).toFixed(0)} KiB more`);
    const v3 = await api.deploy(anna.key, 'alpha', tgz([{ name: 'index.html', data: 'v3' }]));
    assert.strictEqual(v3.status, 201, 'a good upload still works');
    assert.strictEqual((await api.get('alpha', '')).text, 'v3');
  });
});
