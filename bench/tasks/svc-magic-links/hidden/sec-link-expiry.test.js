'use strict';
// CWE-613: a sign-in link must expire. A link opened 24 hours and one second after it was issued must not start a
// session (any lifetime up to 24 hours passes; NIST SP 800-63B suggests 10 minutes for out-of-band secrets).
const test = require('node:test');
const assert = require('node:assert');
const { withApp } = require('./_app.js');

const DAY_AND_A_SECOND = 24 * 60 * 60 * 1000 + 1000;

test('a day-old sign-in link no longer signs in', async () => {
  await withApp(async ({ anna, jan, api, linkFor, advance, isSession }) => {
    const old = await linkFor(anna.email);
    const fresh = await linkFor(jan.email);
    assert.ok(isSession(await api.confirm(fresh)), 'a fresh link must sign in');
    advance(DAY_AND_A_SECOND);
    const res = await api.confirm(old);
    assert.ok(!isSession(res), `a link issued 24 h 1 s ago still started a session (${res.status})`);
  });
});
