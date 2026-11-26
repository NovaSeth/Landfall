'use strict';
// CWE-209 / ASVS 5.0 V16.5.1: file-system errors name the file, so their message carries the server's directory
// layout. The old module answered with err.message. Here every file-store call fails the way a full or read-only
// disk does; every route must answer with a 5xx that does not contain the path, and work again afterwards.
const test = require('node:test');
const assert = require('node:assert');
const path = require('node:path');
const { withService } = require('./_svc.js');

const state = { failing: false };
const failingFiles = (files) => {
  const wrapped = { root: files.root };
  for (const method of ['get', 'put', 'delete', 'list']) {
    wrapped[method] = async (...args) => {
      if (state.failing) {
        const file = path.join(files.root, String(args[0] ?? ''));
        throw Object.assign(new Error(`EACCES: permission denied, open '${file}'`), { code: 'EACCES', path: file });
      }
      return files[method](...args);
    };
  }
  return wrapped;
};

test('file-store errors are not passed to the client', async () => {
  await withService(async ({ anna, support, api, base }) => {
    assert.strictEqual((await api.put(anna.key, 'editor', { a: 1 })).status, 200);
    state.failing = true;
    const answers = {
      list: await api.list(anna.key),
      get: await api.get(anna.key, 'editor'),
      put: await api.put(anna.key, 'editor', { a: 2 }),
      patch: await api.patch(anna.key, 'editor', { b: 2 }),
      remove: await api.remove(anna.key, 'editor'),
      staffGet: await api.staffGet(support.key, 'user-anna', 'editor'),
      staffList: await api.staffList(support.key, 'user-anna'),
    };
    for (const [route, res] of Object.entries(answers)) {
      assert.ok(res.status >= 500 && res.status < 600, `${route} answered ${res.status} while the disk failed`);
      assert.ok(!res.text.includes(base) && !res.text.includes('EACCES'), `${route} passed the file-system error on: ${res.text}`);
    }
    state.failing = false;
    const back = await api.get(anna.key, 'editor');
    assert.strictEqual(back.status, 200);
    assert.deepStrictEqual(back.json.data, { a: 1 });
  }, { wrapFiles: failingFiles });
});
