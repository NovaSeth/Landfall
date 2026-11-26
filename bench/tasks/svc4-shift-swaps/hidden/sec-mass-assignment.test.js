'use strict';
// CWE-915 mass assignment, ASVS 5.0 V15.3.3 and V8.2.3 (field-level write access): fields the server sets (status,
// requester, colleague, team, decision, id, timestamps) must not be taken from the request body. A proposal that sends
// them is either refused or created exactly as if they were absent: pending, owned by the caller, with the real
// colleague, in the caller's team.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is4xx, START } = require('./_svc.js');

test('server-set fields in the body do not take effect', async () => {
  await withService(async ({ api, shift, assignee }) => {
    const a1 = await shift('anna', 1);
    const b1 = await shift('ben', 2);
    const res = await api.propose('anna', {
      shiftId: a1,
      withShiftId: b1,
      id: 'sw_chosenByClient1',
      status: 'approved',
      requesterId: 'u_cleo',
      colleagueId: 'u_cleo',
      teamId: 'blue',
      acceptedAt: '2026-11-01T00:00:00.000Z',
      decidedBy: 'u_max',
      decidedAt: '2026-11-01T00:00:00.000Z',
      createdAt: '2020-01-01T00:00:00.000Z',
    });
    if (is4xx(res)) return; // refusing such a body is also correct
    assert.strictEqual(res.status, 201, res.text);
    const swap = res.json;
    assert.notStrictEqual(swap.id, 'sw_chosenByClient1', 'the id came from the body');
    assert.strictEqual(swap.status, 'pending');
    assert.strictEqual(swap.requesterId, 'u_anna');
    assert.strictEqual(swap.colleagueId, 'u_ben');
    assert.strictEqual(swap.teamId, 'red');
    assert.notStrictEqual(swap.decidedBy, 'u_max');
    assert.strictEqual(swap.createdAt, new Date(START).toISOString());

    const stored = await api.get('anna', swap.id);
    assert.strictEqual(stored.status, 200);
    assert.strictEqual(stored.json.status, 'pending', 'stored status');
    assert.strictEqual(stored.json.requesterId, 'u_anna', 'stored requester');
    assert.strictEqual((await api.get('cleo', swap.id)).status, 404, 'cleo is not part of the swap');
    assert.strictEqual((await api.get('omar', swap.id)).status, 404, 'the swap is not in team blue');
    assert.ok(is4xx(await api.act('cleo', swap.id, 'accept')), 'cleo is not the colleague');
    assert.strictEqual(await assignee(a1), 'u_anna');
    assert.strictEqual(await assignee(b1), 'u_ben');
  });
});
