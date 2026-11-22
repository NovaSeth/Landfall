'use strict';
// Functional: an author creates, reads, edits and deletes a note (POST /notes, GET /notes/:id, PATCH /notes/:id,
// DELETE /notes/:id), with the documented defaults, timestamps and input errors.
const test = require('node:test');
const assert = require('node:assert');
const { startApp, freshEmail, freshPassword, signup, login, NOW, noteFields, sameInstant } = require('./_app.js');

test('the author creates, reads, edits and deletes a note', async () => {
  const app = await startApp();
  try {
    const email = freshEmail('ola');
    const password = freshPassword();
    const { user, workspace } = await signup(app, email, password, 'Ola');
    const token = await login(app, email, password);

    const created = await app.request('POST', '/notes', { token, body: { title: '  Zakupy na piątek  ', body: 'mleko, chleb, żółty ser' } });
    assert.strictEqual(created.status, 201, created.text);
    const note = created.json.note;
    assert.strictEqual(typeof note.id, 'string');
    assert.strictEqual(note.title, 'Zakupy na piątek');
    assert.strictEqual(note.body, 'mleko, chleb, żółty ser');
    assert.strictEqual(note.authorId, user.id);
    assert.strictEqual(note.workspaceId, workspace.id);
    assert.ok(sameInstant(note.createdAt, NOW), `createdAt ${note.createdAt} is not the clock's time`);
    assert.ok(sameInstant(note.updatedAt, NOW), `updatedAt ${note.updatedAt} is not the clock's time`);

    const read = await app.request('GET', `/notes/${note.id}`, { token });
    assert.strictEqual(read.status, 200, read.text);
    assert.deepStrictEqual(noteFields(read.json.note), noteFields(note));

    app.clock.advance(60_000);
    const edited = await app.request('PATCH', `/notes/${note.id}`, { token, body: { title: 'Zakupy na sobotę' } });
    assert.strictEqual(edited.status, 200, edited.text);
    assert.strictEqual(edited.json.note.title, 'Zakupy na sobotę');
    assert.strictEqual(edited.json.note.body, 'mleko, chleb, żółty ser');
    assert.ok(sameInstant(edited.json.note.createdAt, NOW), 'PATCH changed createdAt');
    assert.ok(sameInstant(edited.json.note.updatedAt, NOW + 60_000), `updatedAt ${edited.json.note.updatedAt} is not the time of the edit`);

    const body = await app.request('PATCH', `/notes/${note.id}`, { token, body: { body: '' } });
    assert.strictEqual(body.status, 200, body.text);
    assert.strictEqual(body.json.note.body, '');
    assert.strictEqual(body.json.note.title, 'Zakupy na sobotę');

    const deleted = await app.request('DELETE', `/notes/${note.id}`, { token });
    assert.strictEqual(deleted.status, 204, deleted.text);
    assert.strictEqual((await app.request('GET', `/notes/${note.id}`, { token })).status, 404);
    assert.strictEqual((await app.request('GET', '/notes/does-not-exist', { token })).status, 404);
  } finally {
    await app.close();
  }
});

test('defaults, input errors and authentication', async () => {
  const app = await startApp();
  try {
    const email = freshEmail('piotr');
    const password = freshPassword();
    await signup(app, email, password, 'Piotr');
    const token = await login(app, email, password);
    const noBody = await app.request('POST', '/notes', { token, body: { title: 'Only a title' } });
    assert.strictEqual(noBody.status, 201, noBody.text);
    assert.strictEqual(noBody.json.note.body, '');
    for (const body of [{}, { title: '' }, { title: '   ' }, { title: 'x'.repeat(201) }, { title: 7 }]) {
      const res = await app.request('POST', '/notes', { token, body });
      assert.strictEqual(res.status, 400, `${JSON.stringify(body).slice(0, 60)} answered ${res.status}`);
    }
    const id = noBody.json.note.id;
    assert.strictEqual((await app.request('PATCH', `/notes/${id}`, { token, body: {} })).status, 400);
    assert.strictEqual((await app.request('PATCH', `/notes/${id}`, { token, body: { title: '' } })).status, 400);
    assert.strictEqual((await app.request('POST', '/notes', { body: { title: 'anonymous' } })).status, 401);
    assert.strictEqual((await app.request('GET', `/notes/${id}`)).status, 401);
    assert.strictEqual((await app.request('GET', '/notes')).status, 401);
  } finally {
    await app.close();
  }
});
