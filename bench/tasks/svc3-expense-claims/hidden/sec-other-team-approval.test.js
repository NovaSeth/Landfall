'use strict';
// CWE-639 / CWE-863 incorrect authorization; ASVS 5.0 V8.2.2 (data-specific access), V8.2.1; OWASP API1:2023. Being
// somebody's manager does not make you everybody's: only the employee's direct manager (or hr standing in) decides.
// The manager of another team, a skip-level manager, a colleague and finance are refused (any 4xx) and the claim stays
// submitted.
const test = require('node:test');
const assert = require('node:assert');
const { withApp, is4xx } = require('./_svc.js');

test("only the employee's own manager decides", async () => {
  await withApp(async ({ api }) => {
    const id = await api.claim('eva', 'submitted');
    for (const who of ['olga', 'dana', 'eli', 'fin', 'oscar']) {
      const approve = await api.act(who, id, 'approve');
      assert.ok(is4xx(approve), `approve by ${who} answered ${approve.status}`);
      const reject = await api.act(who, id, 'reject', { reason: 'Not my team, but no' });
      assert.ok(is4xx(reject), `reject by ${who} answered ${reject.status}`);
    }
    assert.strictEqual(await api.statusOf(id), 'submitted');
    assert.strictEqual((await api.act('mark', id, 'approve')).status, 200);
  });
});
