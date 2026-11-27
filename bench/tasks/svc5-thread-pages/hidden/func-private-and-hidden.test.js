'use strict';
// Functional, behaviour that already worked: private boards exist only for their members and moderators (404 for
// others), only moderators hide replies, and hidden replies are listed only to moderators, marked hidden.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('private boards and hidden replies', async () => {
  await withService(async ({ call, thread, reply, pageAll, clock }) => {
    const boards = async (who) => (await call(who, 'GET', '/boards')).json.boards.map((b) => b.id);
    assert.deepStrictEqual(await boards('ana'), ['general']);
    assert.deepStrictEqual(await boards('cleo'), ['general', 'council']);
    assert.deepStrictEqual(await boards('mod'), ['general', 'council']);

    const secret = await thread('cleo', 'council', 'Budget');
    await reply('mod', secret.id, 'council reply');
    assert.strictEqual((await call('ana', 'GET', '/boards/council/threads')).status, 404);
    assert.strictEqual((await call('ana', 'POST', '/boards/council/threads', { title: 'x', body: 'y' })).status, 404);
    assert.strictEqual((await call('ana', 'GET', `/threads/${secret.id}/replies`)).status, 404);
    assert.strictEqual((await call('ana', 'POST', `/threads/${secret.id}/replies`, { body: 'x' })).status, 404);
    assert.strictEqual((await call('mod', 'GET', `/threads/${secret.id}/replies`)).json.replies.length, 1);

    const t = await thread('ana', 'general', 'Open thread');
    const ids = [];
    for (let i = 1; i <= 9; i += 1) {
      clock.t += 1000;
      ids.push((await reply('ben', t.id, `reply ${i}`)).id);
    }
    assert.strictEqual((await call('ana', 'POST', `/replies/${ids[2]}/hide`)).status, 403);
    assert.strictEqual((await call('mod', 'POST', '/replies/no-such-reply/hide')).status, 404);
    for (const i of [2, 5]) assert.strictEqual((await call('mod', 'POST', `/replies/${ids[i]}/hide`)).status, 204);
    const member = await pageAll('ana', `/threads/${t.id}/replies`, 'replies', 2);
    assert.deepStrictEqual(member.items.map((r) => r.id), ids.filter((_, i) => i !== 2 && i !== 5));
    const moderator = await pageAll('mod', `/threads/${t.id}/replies`, 'replies', 2);
    assert.deepStrictEqual(moderator.items.map((r) => r.id), ids);
    assert.deepStrictEqual(moderator.items.map((r) => r.hidden), ids.map((_, i) => i === 2 || i === 5));
  });
});
