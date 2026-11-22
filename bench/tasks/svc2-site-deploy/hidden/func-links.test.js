'use strict';
// Functional (docs/spec.md, Publishing an archive): symbolic links are served from what they point to, relative to
// the directory that holds them; hard links publish the content of the file they name.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');
const { tgz } = require('./_tar.js');

test('links inside the site are published', async () => {
  await withService(async ({ anna, api }) => {
    await api.createSite(anna.key, 'alpha');
    const res = await api.deploy(anna.key, 'alpha', tgz([
      { name: 'index.html', data: 'home' },
      { name: 'v2/guide.html', data: 'guide v2' },
      { name: 'v2/index.html', data: 'v2 home' },
      { name: 'latest', type: '2', linkname: 'v2' },
      { name: 'start.html', type: '2', linkname: 'v2/guide.html' },
      { name: 'v2/home.html', type: '2', linkname: '../index.html' },
      { name: 'copy.html', type: '1', linkname: 'v2/guide.html' },
      { name: 'docs/manual.html', type: '1', linkname: 'v2/guide.html' },
    ]));
    assert.strictEqual(res.status, 201, res.text);
    assert.strictEqual(res.json.files, 5, 'regular files and hard links count, symbolic links do not');
    assert.strictEqual(res.json.bytes, 4 + 8 + 7 + 8 + 8);
    const expected = {
      'latest/guide.html': 'guide v2',
      'latest/': 'v2 home',
      'start.html': 'guide v2',
      'v2/home.html': 'home',
      'copy.html': 'guide v2',
      'docs/manual.html': 'guide v2',
    };
    for (const [file, content] of Object.entries(expected)) {
      const got = await api.get('alpha', file);
      assert.strictEqual(got.status, 200, `${file}: ${got.status}`);
      assert.strictEqual(got.text, content, file);
      assert.strictEqual(got.headers['content-type'], 'text/html; charset=utf-8', file);
    }
  });
});
