'use strict';
// Functional: every route but the widget needs a known bearer token.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('missing, malformed and unknown tokens answer 401', async () => {
  await withService(async ({ tokens, request, poll, api }) => {
    const p = await poll(tokens.ana, { title: 'Lunch', options: ['Pizza', 'Soup'] });
    const routes = [
      ['POST', '/polls', { title: 'X', options: ['a', 'b'] }],
      ['GET', `/polls/${encodeURIComponent(p.id)}`, undefined],
      ['PUT', `/polls/${encodeURIComponent(p.id)}/vote`, { optionId: 'o1' }],
      ['POST', `/polls/${encodeURIComponent(p.id)}/close`, undefined],
    ];
    for (const [method, path, body] of routes) {
      for (const variant of [{}, { headers: { authorization: tokens.ana } }, { headers: { authorization: `Basic ${tokens.ana}` } }, { token: 'pl_nope' }]) {
        const res = await request(method, path, { body, ...variant });
        assert.strictEqual(res.status, 401, `${method} ${path} answered ${res.status}`);
        assert.strictEqual(res.json?.code, 'UNAUTHENTICATED');
      }
    }
    const after = await api.get(tokens.ben, p.id);
    assert.strictEqual(after.json.voters, 0, 'no vote was recorded');
    assert.strictEqual(after.json.closed, false, 'the poll was not closed');
    assert.strictEqual((await api.embed(p.id)).status, 200, 'the widget needs no token');
    assert.deepStrictEqual((await request('GET', '/health')).json, { ok: true });
  });
});
