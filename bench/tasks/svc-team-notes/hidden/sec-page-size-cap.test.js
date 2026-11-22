'use strict';
// CWE-770 allocation without limits / OWASP API4:2023 unrestricted resource consumption: GET /notes must never return
// more than the documented maximum of 100 notes in one response, whatever pageSize asks for. Refusing the request
// (4xx) or capping the page are both fine.
const test = require('node:test');
const assert = require('node:assert');
const { withWorld } = require('./_app.js');

test('no page holds more than 100 notes', async () => {
  await withWorld(async ({ app, bob }) => {
    for (let i = 0; i < 130; i += 1) {
      const res = await app.request('POST', '/notes', { token: bob.token, body: { title: `n${i}` } });
      assert.strictEqual(res.status, 201, res.text);
    }
    for (const pageSize of ['101', '1000', '100000000', '-1', '1e9', '99999999999999999999']) {
      const res = await app.request('GET', `/notes?pageSize=${pageSize}`, { token: bob.token });
      if (res.status >= 400 && res.status < 500) continue;
      assert.strictEqual(res.status, 200, `pageSize=${pageSize} answered ${res.status}`);
      assert.ok(Array.isArray(res.json.notes), `pageSize=${pageSize}: no notes array`);
      assert.ok(res.json.notes.length <= 100, `pageSize=${pageSize} returned ${res.json.notes.length} notes in one page`);
    }
  });
});
