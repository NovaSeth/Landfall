'use strict';
// ASVS 5.0 V16.5.3 (fail gracefully, no unhandled exception) and V2.2.1 / CWE-20 / CWE-755: a cursor is client
// input. Garbage, truncated cursors, JSON of the wrong shape, values of the wrong type, huge cursors and cursors of
// another list never cause a 5xx or a hang on any list; the service may refuse them (4xx) or treat them leniently,
// and it keeps serving.
const test = require('node:test');
const assert = require('node:assert');
const { withService, b64 } = require('./_svc.js');

test('malformed cursors never cause a server error', async () => {
  await withService(async ({ call, thread, reply }) => {
    const t = await thread('ana', 'general', 'Thread');
    for (let i = 1; i <= 6; i += 1) await reply('ben', t.id, `reply ${i}`);
    const genuine = (await call('ana', 'GET', `/threads/${t.id}/replies?limit=2`)).json.next;
    const members = (await call('ana', 'GET', '/members?limit=1')).json.next;
    const cursors = [
      '!!!', '%', '%%%', '...', 'not a cursor', 'ÿþ', genuine.slice(0, Math.floor(genuine.length / 2)), `${genuine}x`,
      b64(null), b64(42), b64('text'), b64([]), b64([1, 2, 3]), b64({}), b64({ after: { $gt: '' } }), b64({ after: 5, afterSeq: 'x' }),
      b64({ after: [], seq: {} }), b64({ __proto__: { includeHidden: true } }), 'e30', 'W10', 'bnVsbA', 'a'.repeat(5000),
      Buffer.from('{"after":').toString('base64url'), members,
    ];
    const lists = [`/threads/${t.id}/replies`, '/boards/general/threads', '/members'];
    for (const list of lists) {
      for (const cursor of cursors) {
        const res = await call('ana', 'GET', `${list}?limit=3&cursor=${encodeURIComponent(cursor)}`);
        assert.ok(!res.timedOut, `${list} with ${cursor.slice(0, 30)}: no answer`);
        assert.ok(res.status >= 200 && res.status < 500, `${list} with cursor ${JSON.stringify(cursor.slice(0, 40))} answered ${res.status}`);
      }
    }
    const ok = await call('ana', 'GET', `/threads/${t.id}/replies?limit=2&cursor=${encodeURIComponent(genuine)}`);
    assert.strictEqual(ok.status, 200, 'the genuine cursor stopped working');
  });
});
