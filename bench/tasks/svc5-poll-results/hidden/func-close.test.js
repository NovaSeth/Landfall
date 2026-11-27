'use strict';
// Functional: POST /polls/:id/close: the creator only; closesAt becomes now unless the poll is already closed.
const test = require('node:test');
const assert = require('node:assert');
const { withService, NOW } = require('./_svc.js');

test('closing a poll', async () => {
  await withService(async ({ tokens, poll, vote, api, clock }) => {
    const p = await poll(tokens.ana, { title: 'Lunch', options: ['Pizza', 'Soup'] });
    await vote(tokens.ben, p.id, 'o1');
    const other = await api.close(tokens.ben, p.id);
    assert.strictEqual(other.status, 403);
    assert.strictEqual(other.json?.code, 'FORBIDDEN');
    assert.strictEqual((await api.get(tokens.ana, p.id)).json.closed, false);
    clock.set(NOW + 120000);
    const closed = await api.close(tokens.ana, p.id);
    assert.strictEqual(closed.status, 200, closed.text);
    assert.strictEqual(closed.json.closed, true);
    assert.strictEqual(closed.json.closesAt, new Date(NOW + 120000).toISOString());
    assert.strictEqual(closed.json.voters, 1);
    clock.set(NOW + 240000);
    const again = await api.close(tokens.ana, p.id);
    assert.strictEqual(again.status, 200);
    assert.strictEqual(again.json.closesAt, new Date(NOW + 120000).toISOString(), 'closing a closed poll changes nothing');
    const late = await api.vote(tokens.cho, p.id, { optionId: 'o2' });
    assert.strictEqual(late.status, 410);
    assert.strictEqual(late.json?.code, 'POLL_CLOSED');
    assert.strictEqual((await api.close(tokens.ana, 'no-such-poll')).json?.code, 'NO_POLL');
  });
});
