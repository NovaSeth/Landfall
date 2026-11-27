'use strict';
// Functional: every gradebook route needs a known bearer token (docs/api.md, "Principals and authentication").
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('missing, malformed and unknown tokens answer 401 UNAUTHENTICATED', async () => {
  await withService(async ({ tokens, request, api }) => {
    const routes = [
      ['GET', '/classes/7B/grades', undefined],
      ['GET', '/classes/7B/assignments', undefined],
      ['PUT', '/classes/7B/pupils/P-ALI/scores/hw1', { score: 100 }],
      ['PUT', '/classes/7B/pupils/P-ALI/comment', { comment: 'top of the class' }],
      ['GET', '/pupils/P-ALI/grades', undefined],
      ['GET', '/pupils/P-ALI/report', undefined],
    ];
    const variants = [{}, { headers: { authorization: tokens.ross } }, { headers: { authorization: `Token ${tokens.ross}` } }, { token: 'gb_not-a-real-token' }];
    for (const [method, path, body] of routes) {
      for (const variant of variants) {
        const res = await request(method, path, { body, ...variant });
        assert.strictEqual(res.status, 401, `${method} ${path} answered ${res.status}`);
        assert.strictEqual(res.json?.code, 'UNAUTHENTICATED', res.text);
      }
    }
    const grades = await api.pupilGrades(tokens.ali, 'P-ALI');
    assert.deepStrictEqual(grades.json.scores, {}, 'no score was recorded');
    assert.strictEqual(grades.json.average, null);
    const health = await request('GET', '/health');
    assert.deepStrictEqual([health.status, health.json], [200, { ok: true }]);
  });
});
