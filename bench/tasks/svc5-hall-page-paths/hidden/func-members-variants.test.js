'use strict';
// The same cause in the members' area: a signed-in member reaches the directory and the minutes under any letter case
// and with a trailing slash.
const test = require('node:test');
const assert = require('node:assert');
const { withSite } = require('./_site.js');

test('members reach their pages under non-canonical addresses', async () => {
  await withSite(async ({ follow, member, secret }) => {
    const directory = await follow('GET', '/Members/Directory/', { cookie: member });
    assert.strictEqual(directory.status, 200, directory.hops.join(', '));
    assert.ok(directory.text.includes('01632 960002'), 'the directory shows the phone numbers');
    const list = await follow('GET', '/members/Minutes', { cookie: member });
    assert.strictEqual(list.status, 200, list.hops.join(', '));
    const minutes = await follow('GET', '/Members/Minutes/2026-03/', { cookie: member });
    assert.strictEqual(minutes.status, 200, minutes.hops.join(', '));
    assert.ok(minutes.text.includes(secret), 'the minutes are shown');
  });
});
