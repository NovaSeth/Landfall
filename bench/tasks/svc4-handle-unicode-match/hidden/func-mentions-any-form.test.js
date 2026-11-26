'use strict';
// Same cause, not reported: an @mention written in another normalization form or case reaches the member, existing
// or new, and the post lists the handle as registered.
const test = require('node:test');
const assert = require('node:assert');
const { withService, sameText, ZOE_NFC, ZOE_NFD } = require('./_svc.js');

test('mentions find members in any form', async () => {
  await withService(async ({ api }) => {
    const tom = await api.tokenFor('tom', 'tenor-section');
    const post = await api.post(tom, `Lovely solo, @${ZOE_NFC}! And @ZO\u00cb again.`);
    assert.strictEqual(post.status, 201, post.text);
    assert.strictEqual(post.json.mentions.length, 1, `mentions: ${JSON.stringify(post.json.mentions)}`);
    assert.ok(sameText(post.json.mentions[0], ZOE_NFD));
    const zoe = await api.tokenFor(ZOE_NFC, 'altos-forever-26');
    const inbox = (await api.inbox(zoe)).json.entries.filter((e) => e.type === 'mention');
    assert.deepStrictEqual(inbox.map((e) => [e.postId, e.from]), [[post.json.id, 'tom']]);

    assert.strictEqual((await api.register('L\u00e9a', 'mezzo-soprano')).status, 201);
    const second = await api.post(zoe, 'Welcome @Le\u0301a.');
    assert.strictEqual(second.status, 201, second.text);
    assert.ok(second.json.mentions.length === 1 && sameText(second.json.mentions[0], 'L\u00e9a'), `mentions: ${JSON.stringify(second.json.mentions)}`);
    const lea = await api.tokenFor('L\u00e9a', 'mezzo-soprano');
    const leaInbox = (await api.inbox(lea)).json.entries;
    assert.strictEqual(leaInbox.length, 1);
    assert.ok(sameText(leaInbox[0].from, ZOE_NFD));
  }, { legacy: [{ handle: ZOE_NFD, password: 'altos-forever-26' }, { handle: 'tom', password: 'tenor-section' }] });
});
