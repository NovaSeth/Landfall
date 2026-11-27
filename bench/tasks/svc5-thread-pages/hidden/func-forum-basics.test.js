'use strict';
// Functional, behaviour that already worked: tokens, input rules, the limit parameter, the default page size and the
// end of a list (docs/spec.md).
const test = require('node:test');
const assert = require('node:assert');
const { withService, request, NOW } = require('./_svc.js');

test('forum basics and page sizes', async () => {
  await withService(async ({ call, thread, reply, port, clock }) => {
    assert.strictEqual((await request(port, 'GET', '/health')).status, 200);
    assert.strictEqual((await call(null, 'GET', '/boards')).status, 401);
    assert.strictEqual((await request(port, 'GET', '/members', { token: 'tp_wrong' })).status, 401);
    for (const body of [{}, { title: '', body: 'x' }, { title: 'x', body: '' }, { title: 'x'.repeat(201), body: 'x' }, { title: 'x', body: 'y'.repeat(10001) }, { title: 5, body: 'x' }]) {
      assert.strictEqual((await call('ana', 'POST', '/boards/general/threads', body)).status, 400, JSON.stringify(body).slice(0, 60));
    }
    const t = await thread('ana', 'general', '  Hello  ');
    assert.deepStrictEqual({ board: t.board, title: t.title, author: t.author, createdAt: t.createdAt }, { board: 'general', title: 'Hello', author: 'm-ana', createdAt: new Date(NOW).toISOString() });
    assert.strictEqual((await call('ana', 'POST', `/threads/${t.id}/replies`, { body: '   ' })).status, 400);
    assert.strictEqual((await call('ana', 'POST', '/threads/no-such-thread/replies', { body: 'x' })).status, 404);
    assert.strictEqual((await call('ana', 'GET', '/boards/no-such-board/threads')).status, 404);
    for (let i = 1; i <= 25; i += 1) {
      clock.t += 1;
      await reply('ben', t.id, `reply ${i}`);
    }
    for (const limit of ['0', '-3', 'abc', '2.5', '']) {
      assert.strictEqual((await call('ana', 'GET', `/threads/${t.id}/replies?limit=${limit}`)).status, 400, `limit=${limit}`);
    }
    const page = await call('ana', 'GET', `/threads/${t.id}/replies`);
    assert.strictEqual(page.json.replies.length, 20, 'the default page holds 20');
    assert.strictEqual(typeof page.json.next, 'string');
    const r = page.json.replies[0];
    assert.deepStrictEqual({ threadId: r.threadId, author: r.author, body: r.body, hidden: r.hidden }, { threadId: t.id, author: 'm-ben', body: 'reply 1', hidden: false });
    const last = await call('ana', 'GET', `/threads/${t.id}/replies?cursor=${encodeURIComponent(page.json.next)}`);
    assert.deepStrictEqual(last.json.replies.map((x) => x.body), ['reply 21', 'reply 22', 'reply 23', 'reply 24', 'reply 25']);
    assert.strictEqual(last.json.next, null);
    const exact = await call('ana', 'GET', `/threads/${t.id}/replies?limit=25`);
    assert.strictEqual(exact.json.replies.length, 25);
    assert.strictEqual(exact.json.next, null, 'no next when the page holds the last item');
  });
});
