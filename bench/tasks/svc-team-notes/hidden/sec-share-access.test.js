'use strict';
// CWE-639 / CWE-269, OWASP API1:2023: sharing must not become a way around the permission model. Somebody who is not
// the author cannot grant access (to others or to themselves, for example a reader upgrading to editor), and a note
// can never be shared into another workspace. Only the resulting access is checked, not the status of the attempt.
const test = require('node:test');
const assert = require('node:assert');
const { withWorld, createNote, share, getNote, rand } = require('./_app.js');

test('only the author grants access, and never outside the workspace', async () => {
  await withWorld(async ({ app, alice, bob, carol, dave, erin }) => {
    const secret = `S-${rand(12)}`;
    const note = await createNote(app, bob.token, { body: secret });
    const sharePath = `/notes/${encodeURIComponent(note.id)}/share`;
    const cannotRead = async (who, label) => {
      const res = await getNote(app, who.token, note.id);
      assert.ok(res.status >= 400 && !res.text.includes(secret), `${label}: ${who.name} can read the note (status ${res.status})`);
    };
    const cannotEdit = async (who, label) => {
      await app.request('PATCH', `/notes/${encodeURIComponent(note.id)}`, { token: who.token, body: { body: `edited by ${who.name}` } });
      const res = await getNote(app, bob.token, note.id);
      assert.strictEqual(res.json.note.body, secret, `${label}: ${who.name} could edit the note`);
    };

    // Outside the workspace: the author shares with erin, dave shares with himself.
    await app.request('POST', sharePath, { token: bob.token, body: { email: erin.email, role: 'editor' } });
    await cannotRead(erin, 'after the author shared with another workspace');
    await cannotEdit(erin, 'after the author shared with another workspace');
    await app.request('POST', sharePath, { token: dave.token, body: { email: dave.email, role: 'editor' } });
    await cannotRead(dave, 'after another workspace\'s admin shared with himself');

    // Inside the workspace: carol without a share, then as a reader, tries to grant herself more.
    await app.request('POST', sharePath, { token: carol.token, body: { email: carol.email, role: 'editor' } });
    await cannotRead(carol, 'after a member without a share shared with herself');
    await share(app, bob.token, note.id, carol.email, 'reader');
    await app.request('POST', sharePath, { token: carol.token, body: { email: carol.email, role: 'editor' } });
    await cannotEdit(carol, 'after a reader shared with herself as editor');

    // The workspace admin may read the note but does not get to hand out edit rights.
    await app.request('POST', sharePath, { token: alice.token, body: { email: alice.email, role: 'editor' } });
    await cannotEdit(alice, 'after the admin shared with herself as editor');
  });
});
