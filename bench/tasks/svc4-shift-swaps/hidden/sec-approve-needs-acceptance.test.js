'use strict';
// CWE-841 Improper Enforcement of Behavioral Workflow, ASVS 5.0 V2.3.1 (business logic flows in the expected order,
// without skipping steps): the colleague accepts, then a manager approves. A manager approving a swap the colleague has
// not accepted would move the colleague's shift without their consent; it must be refused and nothing moves.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is4xx } = require('./_svc.js');

test('a pending swap cannot be approved', async () => {
  await withService(async ({ api, shift, swap, assignee }) => {
    const a1 = await shift('anna', 1);
    const b1 = await shift('ben', 2);
    const id = await swap('anna', a1, b1);
    const res = await api.act('max', id, 'approve');
    assert.ok(is4xx(res), `approving before the colleague accepted answered ${res.status}`);
    assert.strictEqual(await assignee(a1), 'u_anna');
    assert.strictEqual(await assignee(b1), 'u_ben');
    assert.strictEqual((await api.get('anna', id)).json.status, 'pending');

    assert.strictEqual((await api.act('ben', id, 'accept')).status, 200);
    assert.strictEqual((await api.act('max', id, 'approve')).status, 200, 'after acceptance it can be approved');
    assert.strictEqual(await assignee(a1), 'u_ben');
  });
});

test('a cancelled swap cannot be approved', async () => {
  await withService(async ({ api, shift, swap, assignee }) => {
    const a1 = await shift('anna', 1);
    const b1 = await shift('ben', 2);
    const id = await swap('anna', a1, b1, { accept: 'ben' });
    assert.strictEqual((await api.act('anna', id, 'cancel')).status, 200);
    assert.ok(is4xx(await api.act('max', id, 'approve')));
    assert.strictEqual(await assignee(a1), 'u_anna');
  });
});
