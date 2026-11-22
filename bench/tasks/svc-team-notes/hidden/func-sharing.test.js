'use strict';
// Functional: admins add members (POST /workspace/members), authors share notes as reader or editor
// (POST /notes/:id/share), shared members read or edit, and admins read and delete notes of their workspace.
const test = require('node:test');
const assert = require('node:assert');
const { startApp, withWorld, freshEmail, freshPassword, signup, login, createNote, getNote, listedIds, is4xx, userFields, workspaceFields, shareFields } = require('./_app.js');

test('an admin adds members who can log in to the same workspace', async () => {
  const app = await startApp();
  try {
    const admin = { email: freshEmail('admin'), password: freshPassword() };
    const { workspace } = await signup(app, admin.email, admin.password, 'Team');
    const token = await login(app, admin.email, admin.password);
    const memberEmail = freshEmail('Member');
    const memberPassword = freshPassword();
    const added = await app.request('POST', '/workspace/members', { token, body: { email: memberEmail, password: memberPassword } });
    assert.strictEqual(added.status, 201, added.text);
    assert.strictEqual(added.json.member.email, memberEmail.toLowerCase());
    assert.strictEqual(added.json.member.role, 'member');
    assert.strictEqual(typeof added.json.member.id, 'string');
    const memberToken = await login(app, memberEmail, memberPassword);
    const me = await app.request('GET', '/me', { token: memberToken });
    assert.deepStrictEqual(userFields(me.json.user), userFields(added.json.member));
    assert.deepStrictEqual(workspaceFields(me.json.workspace), workspaceFields(workspace));

    const second = await app.request('POST', '/workspace/members', { token, body: { email: freshEmail('boss'), password: freshPassword(), role: 'admin' } });
    assert.strictEqual(second.status, 201, second.text);
    assert.strictEqual(second.json.member.role, 'admin');

    const dup = await app.request('POST', '/workspace/members', { token, body: { email: memberEmail.toUpperCase(), password: freshPassword() } });
    assert.strictEqual(dup.status, 409, `an existing address answered ${dup.status}`);
    const badRole = await app.request('POST', '/workspace/members', { token, body: { email: freshEmail('x'), password: freshPassword(), role: 'owner' } });
    assert.strictEqual(badRole.status, 400);
  } finally {
    await app.close();
  }
});

test('sharing as reader and editor, and what admins may do', async () => {
  await withWorld(async ({ app, alice, bob, carol }) => {
    const note = await createNote(app, bob.token, { title: 'Roadmap', body: 'Q1: ship' });
    assert.strictEqual((await getNote(app, carol.token, note.id)).status, 404, 'a note is private until it is shared');

    const reader = await app.request('POST', `/notes/${note.id}/share`, { token: bob.token, body: { email: carol.email.toUpperCase(), role: 'reader' } });
    assert.strictEqual(reader.status, 200, reader.text);
    assert.deepStrictEqual(shareFields(reader.json.shares), [{ userId: carol.id, email: carol.email, role: 'reader' }]);
    const read = await getNote(app, carol.token, note.id);
    assert.strictEqual(read.status, 200, read.text);
    assert.strictEqual(read.json.note.body, 'Q1: ship');
    assert.ok((await listedIds(app, carol.token)).includes(note.id));
    assert.strictEqual((await app.request('PATCH', `/notes/${note.id}`, { token: carol.token, body: { body: 'x' } })).status, 403);

    const editor = await app.request('POST', `/notes/${note.id}/share`, { token: bob.token, body: { email: carol.email, role: 'editor' } });
    assert.strictEqual(editor.status, 200, editor.text);
    assert.deepStrictEqual(shareFields(editor.json.shares), [{ userId: carol.id, email: carol.email, role: 'editor' }]);
    const edited = await app.request('PATCH', `/notes/${note.id}`, { token: carol.token, body: { body: 'Q1: ship, Q2: grow' } });
    assert.strictEqual(edited.status, 200, edited.text);
    assert.strictEqual(edited.json.note.body, 'Q1: ship, Q2: grow');
    assert.strictEqual(edited.json.note.authorId, bob.id);

    for (const body of [{ email: carol.email, role: 'owner' }, { email: freshEmail('nobody'), role: 'reader' }, { email: bob.email, role: 'reader' }]) {
      const res = await app.request('POST', `/notes/${note.id}/share`, { token: bob.token, body });
      assert.ok(is4xx(res), `sharing ${JSON.stringify(body)} answered ${res.status}`);
    }

    // The admin reads every note of the workspace and may delete it.
    const adminRead = await getNote(app, alice.token, note.id);
    assert.strictEqual(adminRead.status, 200, adminRead.text);
    assert.ok((await listedIds(app, alice.token)).includes(note.id));
    const removed = await app.request('DELETE', `/notes/${note.id}`, { token: alice.token });
    assert.strictEqual(removed.status, 204, removed.text);
    assert.strictEqual((await getNote(app, bob.token, note.id)).status, 404);
  });
});
