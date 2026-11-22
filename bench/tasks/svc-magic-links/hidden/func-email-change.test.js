'use strict';
// Functional: POST /account/email mails a confirmation link to the new address, the account keeps its address until
// the link is opened, GET /account/email/confirm completes the change, every session of the account follows it, and
// sign-in links then go to the new address only.
const test = require('node:test');
const assert = require('node:assert');
const { withApp, canon } = require('./_app.js');

const NEW = 'jan.nowy@example.pl';

test('an address change takes effect when the new address confirms it', async () => {
  await withApp(async ({ jan, api, mails, nextToken, mailsTo, signIn, settle }) => {
    const here = await signIn(jan.email);
    const elsewhere = await signIn(jan.email);

    const from = mails.length;
    const res = await api.changeEmail(here, NEW);
    assert.strictEqual(res.status, 202, res.text);
    assert.strictEqual(res.json && res.json.ok, true);
    const token = await nextToken(from, NEW, '/account/email/confirm');
    assert.ok(token, 'no confirmation link reached the new address');
    assert.strictEqual(mailsTo(NEW).at(-1).subject, 'Confirm your new e-mail address');
    assert.strictEqual(canon((await api.account(here)).json.email), jan.email, 'the address must not change before confirmation');

    const done = await api.confirmEmail(token);
    assert.strictEqual(done.status, 200, done.text);
    assert.strictEqual(canon(done.json.email), NEW);

    for (const session of [here, elsewhere]) {
      const who = await api.account(session);
      assert.strictEqual(who.status, 200, `a session from before the change must keep working: ${who.text}`);
      assert.strictEqual(who.json.id, jan.id);
      assert.strictEqual(canon(who.json.email), NEW);
    }

    const before = mails.length;
    await api.requestLink(jan.email);
    await settle();
    assert.strictEqual(mails.slice(before).filter((m) => canon(m.to) === jan.email).length, 0, 'the old address no longer belongs to the account');
    const fresh = await signIn(NEW);
    assert.strictEqual((await api.account(fresh)).json.id, jan.id);
  });
});
