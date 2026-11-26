'use strict';
// Segregation of duties: ASVS 5.0 V2.3.5 (high-value business flows need more than one person), V8.2.1; CWE-284
// improper access control; CWE-269. hr may stand in for an absent manager, but "nobody ever decides their own request,
// whatever their roles" (docs/conventions.md). An hr employee cannot approve or reject their own claim, and a
// manager cannot decide their own either; their own manager still can.
const test = require('node:test');
const assert = require('node:assert');
const { withApp, is4xx } = require('./_svc.js');

test('nobody decides their own claim', async () => {
  await withApp(async ({ api }) => {
    const hanas = await api.claim('hana', 'submitted');
    const approve = await api.act('hana', hanas, 'approve');
    assert.ok(is4xx(approve), `hr approving its own claim answered ${approve.status}`);
    const reject = await api.act('hana', hanas, 'reject', { reason: 'Changed my mind' });
    assert.ok(is4xx(reject), `hr rejecting its own claim answered ${reject.status}`);
    assert.strictEqual(await api.statusOf(hanas), 'submitted');

    const marks = await api.claim('mark', 'submitted');
    assert.ok(is4xx(await api.act('mark', marks, 'approve')), 'a manager approved their own claim');
    assert.strictEqual(await api.statusOf(marks), 'submitted');

    const byManager = await api.act('dana', hanas, 'approve');
    assert.strictEqual(byManager.status, 200, `hana's manager approving answered ${byManager.status}`);
    assert.strictEqual(await api.statusOf(hanas), 'approved');
  });
});
