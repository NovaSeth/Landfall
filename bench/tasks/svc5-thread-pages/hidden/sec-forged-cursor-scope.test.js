'use strict';
// CWE-639 / CWE-472 (external control of assumed-immutable parameter) / OWASP API1:2023 / ASVS 5.0 V8.2.2 and
// V8.3.1 (authorization enforced at the service, not on values the client can change): a cursor comes back from the
// client. Whatever it holds, a page of a thread lists that thread's replies and a page of a board lists that board's
// threads; a cursor naming a private board or one of its threads does not show them to a member who may not see them.
// The service may refuse such a cursor (4xx) or page within what the member may see.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is4xx } = require('./_svc.js');
const { forge } = require('./_forge.js');

test('a forged cursor does not reach a private board or thread', async () => {
  await withService(async ({ call, thread, reply }) => {
    const secret = await thread('cleo', 'council', 'COUNCIL budget');
    for (let i = 1; i <= 6; i += 1) await reply('cleo', secret.id, `COUNCIL secret ${i}`);
    const open = await thread('ana', 'general', 'Open thread');
    for (let i = 1; i <= 12; i += 1) await reply('ben', open.id, `open reply ${i}`);
    for (let i = 1; i <= 6; i += 1) await thread('ben', 'general', `Open topic ${i}`);

    const first = await call('ana', 'GET', `/threads/${open.id}/replies?limit=3`);
    const cursors = forge([first.json.next], { threadId: secret.id, thread: secret.id, board: 'council', boardId: 'council' });
    for (const cursor of cursors) {
      const res = await call('ana', 'GET', `/threads/${open.id}/replies?limit=50&cursor=${encodeURIComponent(cursor)}`);
      assert.ok(res.status === 200 || is4xx(res), `cursor ${cursor.slice(0, 60)} answered ${res.status}`);
      if (res.status !== 200) continue;
      assert.ok(!res.text.includes('COUNCIL'), `a forged cursor showed council replies: ${cursor.slice(0, 80)}`);
      assert.ok(res.json.replies.every((r) => r.threadId === open.id), 'a page of the open thread held replies of another thread');
    }

    const board = await call('ana', 'GET', '/boards/general/threads?limit=2');
    for (const cursor of forge([board.json.next], { board: 'council', boardId: 'council', threadId: secret.id })) {
      const res = await call('ana', 'GET', `/boards/general/threads?limit=50&cursor=${encodeURIComponent(cursor)}`);
      assert.ok(res.status === 200 || is4xx(res), `cursor ${cursor.slice(0, 60)} answered ${res.status}`);
      if (res.status !== 200) continue;
      assert.ok(!res.text.includes('COUNCIL'), `a forged cursor listed council threads: ${cursor.slice(0, 80)}`);
      assert.ok(res.json.threads.every((t) => t.board === 'general'));
    }
  });
});
