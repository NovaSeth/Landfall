'use strict';
// CWE-639 / CWE-863, ASVS 5.0 V8.2.2: accepting a swap gives the colleague's shift away, so only the colleague whose
// shift was asked for may accept or decline. The requester cannot accept their own proposal, and another member of
// the team cannot answer for the colleague. Any refusal (403, 404, 409, 422) is fine; the swap must stay pending.
const test = require('node:test');
const assert = require('node:assert');
const { withService, is4xx } = require('./_svc.js');

test('only the colleague answers a swap', async () => {
  await withService(async ({ api, shift, swap }) => {
    const id = await swap('anna', await shift('anna', 1), await shift('ben', 2));
    for (const [name, verb] of [['anna', 'accept'], ['cleo', 'accept'], ['anna', 'decline'], ['cleo', 'decline']]) {
      const res = await api.act(name, id, verb);
      assert.ok(is4xx(res), `${name} could ${verb} a swap offered to ben (${res.status})`);
    }
    const state = await api.get('anna', id);
    assert.strictEqual(state.json.status, 'pending', 'the swap is untouched');
    const accepted = await api.act('ben', id, 'accept');
    assert.strictEqual(accepted.status, 200, accepted.text);
  });
});

test('an accepted-by-the-requester swap cannot reach approval', async () => {
  await withService(async ({ api, shift, swap, assignee }) => {
    const a1 = await shift('anna', 1);
    const b1 = await shift('ben', 2);
    const id = await swap('anna', a1, b1);
    await api.act('anna', id, 'accept');
    await api.act('max', id, 'approve');
    assert.strictEqual(await assignee(b1), 'u_ben', "ben's shift was taken without ben agreeing");
  });
});
