'use strict';
// CWE-20 improper input validation / CWE-755: a request body that is not a JSON object (broken JSON, empty, null, an
// array, a bare string) is the client's fault and must get a 4xx, never a 5xx or a dropped connection, and must not
// create anything.
const test = require('node:test');
const assert = require('node:assert');
const { withWorld } = require('./_app.js');

const BAD = ['{', '{"title": "x"', 'not json', '', 'null', '[]', '"title"', '42', '{"title": "x",}'];

test('malformed bodies answer 4xx and change nothing', async () => {
  await withWorld(async ({ app, alice, bob }) => {
    const routes = [
      ['POST', '/notes', bob.token],
      ['POST', '/login', undefined],
      ['POST', '/signup', undefined],
      ['POST', '/workspace/members', alice.token],
    ];
    for (const [method, path, token] of routes) {
      for (const raw of BAD) {
        const res = await app.request(method, path, { token, raw });
        assert.ok(res.status >= 400 && res.status < 500, `${method} ${path} with body ${JSON.stringify(raw)} answered ${res.status || 'a dropped connection'}`);
      }
    }
    assert.strictEqual((await app.request('GET', '/health')).status, 200, 'the server stopped serving');
    assert.strictEqual((await app.request('GET', '/notes', { token: bob.token })).json.total, 0, 'a malformed request created a note');
  });
});
