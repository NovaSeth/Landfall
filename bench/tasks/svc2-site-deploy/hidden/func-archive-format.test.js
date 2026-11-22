'use strict';
// Functional (docs/spec.md, Archive format and Publishing an archive): ustar prefix, pax path records for long names,
// a leading "./", NUL type flags, global headers, skipped entry types, repeated paths, data after the end marker,
// and the 400 answers for bodies that are not gzip or not tar.
const test = require('node:test');
const assert = require('node:assert');
const zlib = require('node:zlib');
const { withService } = require('./_svc.js');
const { entry, header, end, tar, tgz, pad, paxRecord } = require('./_tar.js');

const LONG = `docs/${'very-long-directory-name/'.repeat(6)}chapter-one.html`; // more than 100 bytes

test('the archive format of the spec is read completely', async () => {
  await withService(async ({ anna, api }) => {
    await api.createSite(anna.key, 'alpha');
    const global = Buffer.from(paxRecord('comment', 'made by a build'), 'utf8');
    const archive = Buffer.concat([
      header({ name: 'pax_global_header', type: 'g', size: global.length }), pad(global),
      entry({ name: './', type: '5' }),
      entry({ name: './index.html', data: 'home' }),
      entry({ name: LONG, data: 'chapter one' }),
      entry({ name: 'logo.svg', prefix: 'assets/images/brand', data: '<svg/>' }),
      entry({ name: 'old-style.txt', type: '\0', data: 'nul type' }),
      entry({ name: 'about.html', data: 'first version of about' }),
      entry({ name: 'pipe', type: '6' }),
      entry({ name: 'deep/er/still/file.txt', data: 'implicit dirs' }),
      entry({ name: 'short.txt', data: 'pax wins', pax: { path: 'renamed/by-pax.txt', mtime: '1700000000.5' } }),
      entry({ name: 'about.html', data: 'about' }),
      end(),
      Buffer.from('trailing bytes after the end marker are ignored'),
    ]);
    const res = await api.deploy(anna.key, 'alpha', zlib.gzipSync(archive));
    assert.strictEqual(res.status, 201, res.text);
    const expected = {
      'index.html': 'home',
      [LONG]: 'chapter one',
      'assets/images/brand/logo.svg': '<svg/>',
      'old-style.txt': 'nul type',
      'about.html': 'about',
      'deep/er/still/file.txt': 'implicit dirs',
      'renamed/by-pax.txt': 'pax wins',
    };
    assert.strictEqual(res.json.files, Object.keys(expected).length, 'a path archived twice counts once');
    assert.strictEqual(res.json.bytes, Object.values(expected).reduce((n, v) => n + Buffer.byteLength(v), 0));
    for (const [file, content] of Object.entries(expected)) {
      const got = await api.get('alpha', file);
      assert.strictEqual(got.status, 200, `${file}: ${got.status}`);
      assert.strictEqual(got.text, content, file);
    }
    for (const missing of ['short.txt', 'pipe', 'pax_global_header', 'logo.svg']) {
      assert.strictEqual((await api.get('alpha', missing)).status, 404, missing);
    }
  });
});

test('bodies that are not gzip, not tar or empty answer 400', async () => {
  await withService(async ({ anna, api }) => {
    await api.createSite(anna.key, 'alpha');
    const plainTar = tar([{ name: 'index.html', data: 'x' }]);
    const notUstar = Buffer.from(tar([{ name: 'index.html', data: 'x' }]));
    notUstar.write('gnutar', 257, 'latin1');
    const bodies = {
      'plain text': Buffer.from('this is not an archive at all'),
      'tar without gzip': plainTar,
      'gzip of text': zlib.gzipSync(Buffer.from('hello '.repeat(500))),
      'gzip of a header with a wrong checksum': zlib.gzipSync(Buffer.concat([entry({ name: 'index.html', data: 'x', badChecksum: true }), end()])),
      'gzip of another magic': zlib.gzipSync(notUstar),
      'archive cut inside a file': zlib.gzipSync(plainTar.subarray(0, 600)),
      'archive with only directories': tgz([{ name: 'empty/', type: '5' }]),
      'empty archive': zlib.gzipSync(end()),
      'empty body': Buffer.alloc(0),
    };
    for (const [label, body] of Object.entries(bodies)) {
      const res = await api.deploy(anna.key, 'alpha', body);
      assert.strictEqual(res.status, 400, `${label} answered ${res.status} ${res.text}`);
      assert.strictEqual(typeof res.json?.error, 'string', `${label}: errors are JSON`);
    }
    assert.strictEqual((await api.get('alpha', '')).status, 404, 'nothing was published');
  });
});
