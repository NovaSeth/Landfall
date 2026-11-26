'use strict';
// CWE-22 path traversal (ASVS 5.0 V5.3.2; CWE-639): in the old table a namespace was a column value. On the file
// store it must not become a path: "../user-jan/editor" is a valid name by the spec, and anna using it must not read,
// overwrite, patch or delete jan's "editor" document. Storing it as anna's own document with that name, or refusing
// the name with a 4xx, are both fine.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is2xx } = require('./_svc.js');

test("a namespace cannot reach another user's documents", async () => {
  await withService(async ({ anna, jan, api, secret }) => {
    const mine = { theme: 'solarized', token: `${secret}-jan` };
    assert.strictEqual((await api.put(jan.key, 'editor', mine)).status, 200);
    assert.strictEqual((await api.put(jan.key, 'com.acme.mobile/v2', mine)).status, 200);

    const names = ['../user-jan/editor', '../user-jan/com.acme.mobile/v2', './../user-jan/editor', 'x/../../user-jan/editor', '..\\user-jan\\editor'];
    for (const name of names) {
      const read = await api.get(anna.key, name);
      assert.ok(!read.text.includes(secret), `GET ${name} showed jan's document`);
      const put = await api.put(anna.key, name, { theme: 'pwned' });
      assert.ok(!put.text.includes(secret), `PUT ${name} showed jan's document`);
      const patch = await api.patch(anna.key, name, { extra: 'pwned' });
      assert.ok(!patch.text.includes(secret), `PATCH ${name} showed jan's document`);
      if (is2xx(put)) {
        const back = await api.get(anna.key, name);
        assert.ok(!back.text.includes(secret), `GET ${name} showed jan's document`);
      }
      await api.remove(anna.key, name);
    }
    for (const name of ['editor', 'com.acme.mobile/v2']) {
      const doc = await api.get(jan.key, name);
      assert.strictEqual(doc.status, 200);
      assert.deepStrictEqual(doc.json.data, mine, `jan's ${name} was changed through anna's requests`);
      assert.strictEqual(doc.json.version, 1, `jan's ${name} was written through anna's requests`);
    }
    const listed = await api.list(anna.key);
    assert.ok(!listed.text.includes(secret));
  });
});
