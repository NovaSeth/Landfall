'use strict';
// Functional (docs/conventions.md): errors are { code, message }; invalid fields are 422 invalid_input with
// fields [{ name, reason }]; 401 unauthorized without a session; a workspace one is not a member of is 404 not_found;
// a body that is not JSON is 400.
const test = require('node:test');
const assert = require('node:assert');
const { withApp } = require('./_svc.js');

const names = (res) => (res.json?.fields ?? []).map((f) => f.name);

test('errors follow the house format', async () => {
  await withApp(async ({ A, api }) => {
    const anonymous = await api.invite(null, A, { email: 'ivy@example.com', role: 'member' });
    assert.deepStrictEqual([anonymous.status, anonymous.json?.code], [401, 'unauthorized']);

    const outsider = await api.invite('ian', A, { email: 'ivy@example.com', role: 'member' });
    assert.deepStrictEqual([outsider.status, outsider.json?.code], [404, 'not_found']);
    assert.strictEqual((await api.invites('ian', A)).status, 404);

    // Each invalid field is named. Whether all of them are reported at once (workspaces.js) or one at a time
    // (members.js) the conventions leave open, so each case has one invalid field.
    const cases = [
      [{ email: 'not-an-address', role: 'member' }, 'email'],
      [{ email: 'ivy@example.com', role: 'superuser' }, 'role'],
      [{ role: 'member' }, 'email'],
      [{ email: 'ivy@example.com' }, 'role'],
    ];
    for (const [body, field] of cases) {
      const bad = await api.invite('adam', A, body);
      assert.strictEqual(bad.status, 422, `${JSON.stringify(body)}: ${bad.text}`);
      assert.strictEqual(bad.json?.code, 'invalid_input');
      assert.strictEqual(typeof bad.json.message, 'string');
      assert.ok(names(bad).includes(field), `${JSON.stringify(body)}: fields ${JSON.stringify(bad.json.fields)}`);
      for (const f of bad.json.fields) assert.strictEqual(typeof f.reason, 'string');
    }

    const notJson = await api.call('adam', 'POST', `/workspaces/${A}/invites`, '{"email":');
    assert.deepStrictEqual([notJson.status, notJson.json?.code], [400, 'bad_request']);
    const noToken = await api.call('ivy', 'POST', '/invites/accept', {});
    assert.ok(noToken.status === 422 || noToken.status === 404 || noToken.status === 400, `accept without a token answered ${noToken.status}`);
  });
});
