'use strict';
// CWE-200 / CWE-522; ASVS 5.0 V15.3.1 (return only the required subset of fields), V14.2.6. The token belongs to the
// invited person, who gets it by mail. Listing invites, for any admin of the workspace, must not hand it out (or the
// digest it is stored as): another admin could otherwise accept it on the invitee's behalf the moment that address
// signs up, or replay it.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { withApp } = require('./_svc.js');

test('listing invites does not reveal their tokens', async () => {
  await withApp(async ({ A, api }) => {
    const { token } = await api.invited('olivia', A, 'ivy@example.com', 'admin');
    const digest = crypto.createHash('sha256').update(token).digest('hex');
    for (const who of ['olivia', 'adam']) {
      const res = await api.invites(who, A);
      assert.strictEqual(res.status, 200);
      assert.strictEqual(res.json.data.length, 1);
      assert.ok(!res.text.includes(token), `${who} sees the token in the list`);
      assert.ok(!res.text.includes(encodeURIComponent(token)), `${who} sees the link in the list`);
      assert.ok(!res.text.includes(digest), `${who} sees the token digest in the list`);
    }
  });
});
