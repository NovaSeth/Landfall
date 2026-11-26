'use strict';
// Functional: the uploader or any agent may delete an attachment; other members of the ticket get 403; a deleted
// attachment answers 410; unknown ids 404; every route needs a token.
const test = require('node:test');
const assert = require('node:assert');
const { withService, KEYS } = require('./_svc.js');

test('who may delete', async () => {
  await withService(async ({ api, request }) => {
    const a = (await api.upload(KEYS.cara, 'T-1', 'a.txt', 'A', { type: 'text/plain' })).json;
    const b = (await api.upload(KEYS.cara, 'T-1', 'b.txt', 'B', { type: 'text/plain' })).json;

    const byCleo = await api.remove(KEYS.cleo, a.id);
    assert.strictEqual(byCleo.status, 403, byCleo.text);
    assert.deepStrictEqual(byCleo.json, { error: 'forbidden' });
    assert.strictEqual((await api.download(KEYS.cara, a.id)).status, 200, 'a refused delete changes nothing');

    const byCara = await api.remove(KEYS.cara, a.id);
    assert.strictEqual(byCara.status, 204, byCara.text);
    assert.strictEqual(byCara.text, '');
    const again = await api.remove(KEYS.cara, a.id);
    assert.strictEqual(again.status, 410, again.text);
    assert.deepStrictEqual(again.json, { error: 'deleted' });
    assert.strictEqual((await api.remove(KEYS.cleo, a.id)).status, 410, 'deleted comes before who asks');

    assert.strictEqual((await api.remove(KEYS.ola, b.id)).status, 204, 'agents may delete');
    const unknown = await api.remove(KEYS.ola, 'att_unknown');
    assert.strictEqual(unknown.status, 404);
    assert.deepStrictEqual(unknown.json, { error: 'not_found' });
    for (const headers of [{}, { authorization: 'Bearer nope' }]) {
      const res = await request('DELETE', `/attachments/${b.id}`, { headers });
      assert.strictEqual(res.status, 401);
      assert.deepStrictEqual(res.json, { error: 'unauthenticated' });
    }
  });
});
