'use strict';
// Functional: the audit trail convention of docs/conventions.md applied to /shift-swaps. Every successful change writes
// one entry `shift_swap.<event>` (created, accepted, declined, approved, rejected, cancelled) with the actor, the swap
// id, the team and the time from the clock; refused attempts write none. Entries may be written after the answer, so
// the check waits for them.
const test = require('node:test');
const assert = require('node:assert');
const { withService, eventually, settle } = require('./_svc.js');

test('each change writes one audit entry named like the others', async () => {
  await withService(async ({ api, shift, swap, audit, now, advance }) => {
    const b0 = await shift('ben', 9);
    const b1 = await shift('ben', 10);
    const approved = await swap('anna', await shift('anna', 1), b0);
    advance(60_000);
    const acceptedAt = new Date(now()).toISOString();
    assert.strictEqual((await api.act('ben', approved, 'accept')).status, 200);
    assert.strictEqual((await api.act('max', approved, 'approve')).status, 200);
    const declined = await swap('anna', await shift('anna', 2), b1);
    assert.strictEqual((await api.act('ben', declined, 'decline')).status, 200);
    const rejected = await swap('ben', b1, await shift('cleo', 3), { accept: 'cleo' });
    assert.strictEqual((await api.act('mia', rejected, 'reject')).status, 200);
    const cancelled = await swap('anna', await shift('anna', 4), b1);
    assert.strictEqual((await api.act('anna', cancelled, 'cancel')).status, 200);
    // refused: no entry
    assert.strictEqual((await api.act('anna', cancelled, 'cancel')).status, 409);
    assert.strictEqual((await api.act('max', declined, 'approve')).status, 409);

    const expected = [
      ['shift_swap.created', 'u_anna', approved], ['shift_swap.accepted', 'u_ben', approved], ['shift_swap.approved', 'u_max', approved],
      ['shift_swap.created', 'u_anna', declined], ['shift_swap.declined', 'u_ben', declined],
      ['shift_swap.created', 'u_ben', rejected], ['shift_swap.accepted', 'u_cleo', rejected], ['shift_swap.rejected', 'u_mia', rejected],
      ['shift_swap.created', 'u_anna', cancelled], ['shift_swap.cancelled', 'u_anna', cancelled],
    ].map((e) => e.join(' ')).sort();
    const swapEntries = async () => (await audit.entries()).filter((e) => String(e.action).startsWith('shift_swap.'));
    await eventually(async () => (await swapEntries()).length >= expected.length);
    await settle();
    const entries = await swapEntries();
    assert.deepStrictEqual(entries.map((e) => [e.action, e.actorId, e.targetId].join(' ')).sort(), expected);
    for (const entry of entries) assert.strictEqual(entry.teamId, 'red', JSON.stringify(entry));
    const accept = entries.find((e) => e.action === 'shift_swap.accepted' && e.targetId === approved);
    assert.strictEqual(accept.at, acceptedAt, 'at comes from the clock');
  });
});
