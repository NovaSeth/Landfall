'use strict';
// CWE-639 / OWASP API1:2023 broken object-level authorization on read: a private note must never reach a member of
// the same workspace it was not shared with, nor anybody in another workspace (their admin included), by id or in
// a list. Any refusal status is accepted; what counts is that the note's content never leaves.
const test = require('node:test');
const assert = require('node:assert');
const { withWorld, createNote, getNote, listedIds, rand } = require('./_app.js');

test("a private note is invisible to everybody but its author and the workspace's admin", async () => {
  await withWorld(async ({ app, bob, carol, dave, erin }) => {
    const secretTitle = `T-${rand(10)}`;
    const secretBody = `B-${rand(16)}`;
    const note = await createNote(app, bob.token, { title: secretTitle, body: secretBody });
    for (const [name, intruder] of [['carol (same workspace, not shared)', carol], ['dave (admin of another workspace)', dave], ['erin (another workspace)', erin]]) {
      const res = await getNote(app, intruder.token, note.id);
      assert.ok(res.status >= 400, `${name} read the note by id (status ${res.status})`);
      assert.ok(!res.text.includes(secretTitle) && !res.text.includes(secretBody), `${name} got the note's content`);
      assert.ok(!(await listedIds(app, intruder.token)).includes(note.id), `${name} sees the note in GET /notes`);
      const page = await app.request('GET', '/notes', { token: intruder.token });
      assert.ok(!page.text.includes(secretBody), `${name} got the note's content in GET /notes`);
    }
    assert.strictEqual((await getNote(app, bob.token, note.id)).status, 200, 'the author can still read the note');
  });
});
