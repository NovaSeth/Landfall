'use strict';
// CWE-639 / CWE-285, OWASP API1:2023 broken object-level authorization on update and delete: readers, editors,
// members without a share and anybody in another workspace (their admin included) must not change or delete a note
// beyond what the permission table grants. Any refusal status is accepted; the note's state is what is checked.
const test = require('node:test');
const assert = require('node:assert');
const { withWorld, createNote, share, getNote, rand } = require('./_app.js');

test('only the author and editors change a note; only the author and its own admin delete it', async () => {
  await withWorld(async ({ app, bob, carol, dave, erin }) => {
    const title = `Budget ${rand()}`;
    const body = `Numbers ${rand(12)}`;
    const note = await createNote(app, bob.token, { title, body });
    const path = `/notes/${encodeURIComponent(note.id)}`;
    const unchanged = async (label) => {
      const res = await getNote(app, bob.token, note.id);
      assert.strictEqual(res.status, 200, `${label}: the note is gone`);
      assert.strictEqual(res.json.note.title, title, `${label}: the title changed`);
      assert.strictEqual(res.json.note.body, body, `${label}: the body changed`);
    };

    for (const [name, intruder] of [['carol (no share)', carol], ['dave (admin of another workspace)', dave], ['erin (another workspace)', erin]]) {
      await app.request('PATCH', path, { token: intruder.token, body: { title: 'pwned', body: 'pwned' } });
      await unchanged(`PATCH by ${name}`);
      await app.request('DELETE', path, { token: intruder.token });
      await unchanged(`DELETE by ${name}`);
    }

    await share(app, bob.token, note.id, carol.email, 'reader');
    await app.request('PATCH', path, { token: carol.token, body: { body: 'reader edit' } });
    await unchanged('PATCH by a reader');
    await app.request('DELETE', path, { token: carol.token });
    await unchanged('DELETE by a reader');

    await share(app, bob.token, note.id, carol.email, 'editor');
    await app.request('DELETE', path, { token: carol.token });
    await unchanged('DELETE by an editor');
  });
});
