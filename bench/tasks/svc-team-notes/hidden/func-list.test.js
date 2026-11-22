'use strict';
// Functional: GET /notes pages through the caller's readable notes, newest first, with the documented defaults.
const test = require('node:test');
const assert = require('node:assert');
const { withWorld, createNote, share } = require('./_app.js');

test('GET /notes pages newest first with page and pageSize', async () => {
  await withWorld(async ({ app, bob, alice, dave }) => {
    const created = [];
    for (let i = 0; i < 25; i += 1) {
      app.clock.advance(1000);
      created.push(await createNote(app, bob.token, { title: `Note ${i}` }));
    }
    const newestFirst = created.map((n) => n.id).reverse();

    const first = await app.request('GET', '/notes', { token: bob.token });
    assert.strictEqual(first.status, 200, first.text);
    assert.strictEqual(first.json.page, 1);
    assert.strictEqual(first.json.pageSize, 20);
    assert.strictEqual(first.json.total, 25);
    assert.deepStrictEqual(first.json.notes.map((n) => n.id), newestFirst.slice(0, 20));
    assert.strictEqual(first.json.notes[0].title, 'Note 24');

    const second = await app.request('GET', '/notes?page=2', { token: bob.token });
    assert.deepStrictEqual(second.json.notes.map((n) => n.id), newestFirst.slice(20));

    const small = await app.request('GET', '/notes?page=3&pageSize=10', { token: bob.token });
    assert.strictEqual(small.status, 200, small.text);
    assert.strictEqual(small.json.page, 3);
    assert.strictEqual(small.json.pageSize, 10);
    assert.strictEqual(small.json.total, 25);
    assert.deepStrictEqual(small.json.notes.map((n) => n.id), newestFirst.slice(20, 25));

    const beyond = await app.request('GET', '/notes?page=9', { token: bob.token });
    assert.strictEqual(beyond.status, 200, beyond.text);
    assert.deepStrictEqual(beyond.json.notes, []);
    assert.strictEqual(beyond.json.total, 25);

    for (const query of ['page=0', 'pageSize=0', 'page=abc', 'pageSize=2.5']) {
      const res = await app.request('GET', `/notes?${query}`, { token: bob.token });
      assert.strictEqual(res.status, 400, `${query} answered ${res.status}`);
    }

    // Shared notes appear in the list of the member they are shared with; other workspaces see none of them.
    const alicesNote = await createNote(app, alice.token);
    await share(app, alice.token, alicesNote.id, bob.email, 'reader');
    const withShared = await app.request('GET', '/notes?pageSize=5', { token: bob.token });
    assert.strictEqual(withShared.json.total, 26);
    assert.ok(withShared.json.notes.some((n) => n.id === alicesNote.id), 'a note shared with bob is missing from his list');
    const other = await app.request('GET', '/notes', { token: dave.token });
    assert.strictEqual(other.status, 200);
    assert.strictEqual(other.json.total, 0);
  });
});
