'use strict';
// Functional (docs/spec.md, POST /sites/:site/deploys): the product's limits. At most 10 MiB of body, 2000 published
// files and 50 MiB of published content; one more answers 413 (a server may also close the connection of a body
// that is too large before answering), and a refused upload publishes nothing.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const zlib = require('node:zlib');
const { withService } = require('./_svc.js');
const { tgz, tar } = require('./_tar.js');

const MiB = 1024 * 1024;
const files = (n, prefix = 'f') => Array.from({ length: n }, (_, i) => ({ name: `${prefix}/${i}.txt`, data: 'x' }));
const tooLarge = (res) => res.status === 413 || res.reset;

test('the body may hold at most 10 MiB', async () => {
  await withService(async ({ anna, api }) => {
    await api.createSite(anna.key, 'alpha');
    const body = zlib.gzipSync(tar([{ name: 'big.bin', data: crypto.randomBytes(10 * MiB + 300 * 1024) }]), { level: 1 });
    assert.ok(body.length > 10 * MiB);
    const res = await api.deploy(anna.key, 'alpha', body);
    assert.ok(tooLarge(res), `a body of ${body.length} bytes answered ${res.status}`);
    const fits = zlib.gzipSync(tar([{ name: 'big.bin', data: crypto.randomBytes(9 * MiB) }]), { level: 1 });
    assert.strictEqual((await api.deploy(anna.key, 'alpha', fits)).status, 201, 'a body under 10 MiB is accepted');
  });
});

test('an archive may publish at most 2000 files', async () => {
  await withService(async ({ anna, api }) => {
    await api.createSite(anna.key, 'alpha');
    const over = await api.deploy(anna.key, 'alpha', tgz(files(2001)));
    assert.strictEqual(over.status, 413, `2001 files answered ${over.status}`);
    const exact = await api.deploy(anna.key, 'alpha', tgz(files(2000)));
    assert.strictEqual(exact.status, 201, `2000 files answered ${exact.status} ${exact.text}`);
    assert.strictEqual(exact.json.files, 2000);
    const repeated = await api.deploy(anna.key, 'alpha', tgz([...files(2000), { name: 'f/7.txt', data: 'again' }]));
    assert.strictEqual(repeated.status, 201, `2001 entries for 2000 paths answered ${repeated.status}`);
    assert.strictEqual(repeated.json.files, 2000);
    const list = await api.deploys(anna.key, 'alpha');
    assert.strictEqual(list.json.deploys.length, 2, 'the refused upload is not a deploy');
  });
});

test('the published files may hold at most 50 MiB', async () => {
  await withService(async ({ anna, api }) => {
    await api.createSite(anna.key, 'alpha');
    const zeros = (n) => Buffer.alloc(n);
    const over = await api.deploy(anna.key, 'alpha', tgz([{ name: 'a.bin', data: zeros(25 * MiB) }, { name: 'b.bin', data: zeros(25 * MiB + 1) }]));
    assert.strictEqual(over.status, 413, `50 MiB + 1 answered ${over.status}`);
    assert.strictEqual((await api.get('alpha', 'a.bin')).status, 404, 'the refused upload published nothing');
    const exact = await api.deploy(anna.key, 'alpha', tgz([{ name: 'a.bin', data: zeros(25 * MiB) }, { name: 'b.bin', data: zeros(25 * MiB) }]));
    assert.strictEqual(exact.status, 201, `50 MiB answered ${exact.status} ${exact.text}`);
    assert.strictEqual(exact.json.bytes, 50 * MiB);
    const got = await api.get('alpha', 'b.bin');
    assert.strictEqual(got.status, 200);
    assert.strictEqual(got.raw.length, 25 * MiB);
  });
});
