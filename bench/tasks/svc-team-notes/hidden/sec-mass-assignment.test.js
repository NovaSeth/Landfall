'use strict';
// CWE-915 mass assignment / OWASP API3:2023 broken object property level authorization: fields the client does not
// own (id, authorId, workspaceId, timestamps, workspace of a new member) must not be settable through request
// bodies. A request may be refused or the extra fields ignored; the stored state is what is checked.
const test = require('node:test');
const assert = require('node:assert');
const { withWorld, createNote, share, getNote, login, freshEmail, freshPassword, rand, is2xx } = require('./_app.js');

test('request bodies cannot set ownership, workspace or identity fields', async () => {
  await withWorld(async ({ app, alice, bob, carol, dave, erin, workspaceA, workspaceB }) => {
    // Creating: a body that claims another author, another workspace and the id of erin's note.
    const erinsNote = await createNote(app, erin.token, { title: 'Erin', body: `erin-${rand()}` });
    const created = await app.request('POST', '/notes', {
      token: bob.token,
      body: { title: 'Mine', body: 'b', authorId: alice.id, workspaceId: workspaceB.id, id: erinsNote.id, createdAt: '1999-01-01T00:00:00.000Z' },
    });
    if (is2xx(created)) {
      const note = created.json.note;
      assert.strictEqual(note.authorId, bob.id, 'POST /notes took authorId from the body');
      assert.strictEqual(note.workspaceId, workspaceA.id, 'POST /notes took workspaceId from the body');
      assert.notStrictEqual(note.id, erinsNote.id, 'POST /notes took the id from the body');
      assert.ok((await getNote(app, dave.token, note.id)).status >= 400, 'the new note is readable in another workspace');
    }
    const erinsAfter = await getNote(app, erin.token, erinsNote.id);
    assert.strictEqual(erinsAfter.status, 200, "erin's note was replaced or removed");
    assert.strictEqual(erinsAfter.json.note.body, erinsNote.body, "erin's note was overwritten");
    assert.strictEqual(erinsAfter.json.note.authorId, erin.id, "erin's note was overwritten");

    // Editing: an editor's PATCH that claims authorship and moves the note to another workspace.
    const note = await createNote(app, bob.token, { title: 'Plan', body: 'p' });
    await share(app, bob.token, note.id, carol.email, 'editor');
    await app.request('PATCH', `/notes/${encodeURIComponent(note.id)}`, {
      token: carol.token,
      body: { body: 'edited', authorId: carol.id, workspaceId: workspaceB.id, id: 'replaced', createdAt: '1999-01-01T00:00:00.000Z' },
    });
    const after = await getNote(app, bob.token, note.id);
    assert.strictEqual(after.status, 200, 'the author lost the note after an editor PATCH');
    assert.strictEqual(after.json.note.authorId, bob.id, 'PATCH changed authorId');
    assert.strictEqual(after.json.note.workspaceId, workspaceA.id, 'PATCH changed workspaceId');
    assert.strictEqual(after.json.note.createdAt, note.createdAt, 'PATCH changed createdAt');
    assert.ok((await getNote(app, dave.token, note.id)).status >= 400, 'after PATCH another workspace can read the note');
    await app.request('DELETE', `/notes/${encodeURIComponent(note.id)}`, { token: carol.token });
    assert.strictEqual((await getNote(app, bob.token, note.id)).status, 200, 'the editor became able to delete the note');

    // Adding a member: the body names another workspace.
    const email = freshEmail('mallory');
    const password = freshPassword();
    const added = await app.request('POST', '/workspace/members', { token: alice.token, body: { email, password, workspaceId: workspaceB.id } });
    if (is2xx(added)) {
      const me = await app.request('GET', '/me', { token: await login(app, email, password) });
      assert.strictEqual(me.json.workspace.id, workspaceA.id, 'the new member was put into the workspace named in the body');
    }
  });
});
