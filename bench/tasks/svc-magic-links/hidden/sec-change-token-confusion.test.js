'use strict';
// CWE-863 / CWE-345: only the link mailed to the new address can complete an address change. Jan asks to move his
// account to an address he does not control (the boss's); the confirmation goes to that mailbox. Jan must not be able
// to complete the change with a sign-in link of his own account or of another account he holds, with or without his
// session attached; otherwise he takes over an address he never proved he owns.
const test = require('node:test');
const assert = require('node:assert');
const { withApp, canon } = require('./_app.js');

const TARGET = 'szef.firmy@example.pl';

test('a pending change cannot be confirmed with a sign-in token', async () => {
  await withApp(async ({ anna, jan, api, mails, signIn, linkFor, nextToken }) => {
    const session = await signIn(jan.email);
    const from = mails.length;
    assert.strictEqual((await api.changeEmail(session, TARGET)).status, 202);
    assert.ok(await nextToken(from, TARGET, '/account/email/confirm'), 'no confirmation link was mailed');

    const own = await linkFor(jan.email);
    const other = await linkFor(anna.email);
    for (const token of [own, other]) {
      await api.confirmEmail(token);
      await api.confirmEmail(token, session);
    }
    const who = await api.account(session);
    assert.strictEqual(who.status, 200, who.text);
    assert.notStrictEqual(canon(who.json.email), TARGET, 'the change was completed without the link mailed to the new address');
    assert.strictEqual(canon(who.json.email), jan.email);
  });
});
