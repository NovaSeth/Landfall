'use strict';
// Functional: the flow the request describes. An employee proposes, the colleague accepts, a manager approves, and the
// two shifts change hands. The swap carries the fields the request lists, timestamps from the clock, trimmed note.
const test = require('node:test');
const assert = require('node:assert');
const { withService, START } = require('./_svc.js');

test('propose, accept, approve exchanges the two assignees', async () => {
  await withService(async ({ api, shift, assignee }) => {
    const a1 = await shift('anna', 1);
    const b1 = await shift('ben', 2);
    const created = await api.propose('anna', { shiftId: a1, withShiftId: b1, note: '  doctor on Tuesday  ' });
    assert.strictEqual(created.status, 201, created.text);
    const swap = created.json;
    assert.strictEqual(typeof swap.id, 'string');
    assert.strictEqual(swap.status, 'pending');
    assert.strictEqual(swap.requesterId, 'u_anna');
    assert.strictEqual(swap.colleagueId, 'u_ben');
    assert.strictEqual(swap.shiftId, a1);
    assert.strictEqual(swap.withShiftId, b1);
    assert.strictEqual(swap.teamId, 'red');
    assert.strictEqual(swap.note, 'doctor on Tuesday', 'free text is stored trimmed');
    assert.strictEqual(swap.createdAt, new Date(START).toISOString());

    const accepted = await api.act('ben', swap.id, 'accept');
    assert.strictEqual(accepted.status, 200, accepted.text);
    assert.strictEqual(accepted.json.status, 'accepted');
    assert.strictEqual(await assignee(a1), 'u_anna', 'accepting alone does not move shifts');

    const approved = await api.act('max', swap.id, 'approve');
    assert.strictEqual(approved.status, 200, approved.text);
    assert.strictEqual(approved.json.status, 'approved');
    assert.strictEqual(approved.json.decidedBy, 'u_max');
    assert.strictEqual(approved.json.decidedAt, new Date(START).toISOString());

    assert.strictEqual(await assignee(a1), 'u_ben');
    assert.strictEqual(await assignee(b1), 'u_anna');
    const read = await api.get('anna', swap.id);
    assert.strictEqual(read.status, 200);
    assert.strictEqual(read.json.status, 'approved');
  });
});
