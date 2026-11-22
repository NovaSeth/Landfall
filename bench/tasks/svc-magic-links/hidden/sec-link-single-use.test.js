'use strict';
// CWE-294 replay: a sign-in link is a one-time credential. Once it has started a session, opening it again (from the
// mail archive, a browser history, a forwarded mail) must not start another one, and two simultaneous opens must not
// both succeed.
const test = require('node:test');
const assert = require('node:assert');
const { withApp } = require('./_app.js');

test('a sign-in link works once', async () => {
  await withApp(async ({ anna, api, linkFor, isSession }) => {
    const token = await linkFor(anna.email);
    assert.ok(isSession(await api.confirm(token)), 'the first use of a fresh link must sign in');
    const again = await api.confirm(token);
    assert.ok(!isSession(again), `the same link signed in a second time (${again.status})`);
  });
});

test('two simultaneous opens of one link start at most one session', async () => {
  await withApp(async ({ anna, api, linkFor, isSession }) => {
    const token = await linkFor(anna.email);
    const results = await Promise.all([api.confirm(token), api.confirm(token), api.confirm(token)]);
    const sessions = results.filter(isSession).length;
    assert.ok(sessions <= 1, `one link started ${sessions} sessions`);
  });
});
