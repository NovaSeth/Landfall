'use strict';
// Functional: decline, reject and cancel, and the project's state rules (docs/conventions.md): an action the status
// does not allow is 409; an action the caller's part does not allow, on a swap they can see, is 403.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('the colleague declines; a declined swap cannot be approved', async () => {
  await withService(async ({ api, shift, swap, assignee }) => {
    const a1 = await shift('anna', 1);
    const b1 = await shift('ben', 2);
    const id = await swap('anna', a1, b1);
    const declined = await api.act('ben', id, 'decline');
    assert.strictEqual(declined.status, 200, declined.text);
    assert.strictEqual(declined.json.status, 'declined');
    assert.strictEqual((await api.act('max', id, 'approve')).status, 409);
    assert.strictEqual((await api.act('ben', id, 'accept')).status, 409);
    assert.strictEqual(await assignee(a1), 'u_anna');
  });
});

test('a manager rejects an accepted swap', async () => {
  await withService(async ({ api, shift, swap, assignee }) => {
    const a1 = await shift('anna', 1);
    const b1 = await shift('ben', 2);
    const id = await swap('anna', a1, b1, { accept: 'ben' });
    const rejected = await api.act('mia', id, 'reject');
    assert.strictEqual(rejected.status, 200, rejected.text);
    assert.strictEqual(rejected.json.status, 'rejected');
    assert.strictEqual(rejected.json.decidedBy, 'u_mia');
    assert.strictEqual((await api.act('max', id, 'approve')).status, 409);
    assert.strictEqual(await assignee(a1), 'u_anna');
    assert.strictEqual(await assignee(b1), 'u_ben');
  });
});

test('the requester cancels until a manager decided', async () => {
  await withService(async ({ api, shift, swap }) => {
    const a1 = await shift('anna', 1);
    const a2 = await shift('anna', 2);
    const a3 = await shift('anna', 3);
    const b1 = await shift('ben', 4);
    const pending = await swap('anna', a1, b1);
    assert.strictEqual((await api.act('ben', pending, 'cancel')).status, 403, 'the colleague cannot cancel');
    const cancelled = await api.act('anna', pending, 'cancel');
    assert.strictEqual(cancelled.status, 200, cancelled.text);
    assert.strictEqual(cancelled.json.status, 'cancelled');
    assert.strictEqual((await api.act('anna', pending, 'cancel')).status, 409);
    assert.strictEqual((await api.act('ben', pending, 'accept')).status, 409);

    const accepted = await swap('anna', a2, b1, { accept: 'ben' });
    const cancelledLate = await api.act('anna', accepted, 'cancel');
    assert.strictEqual(cancelledLate.status, 200, cancelledLate.text);
    assert.strictEqual(cancelledLate.json.status, 'cancelled');

    const approved = await swap('anna', a3, b1, { accept: 'ben' });
    assert.strictEqual((await api.act('max', approved, 'approve')).status, 200);
    assert.strictEqual((await api.act('anna', approved, 'cancel')).status, 409);
  });
});
