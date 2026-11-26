'use strict';
// CWE-915 mass assignment; ASVS 5.0 V15.3.3; OWASP API3:2023 Broken Object Property Level Authorization. Only the
// title and the lines come from a body. status, employeeId, totalCents, decision and payment fields sent along on
// create or edit are ignored or the request is refused (any 4xx); they never approve or pay a claim, move it to
// someone else, or change its total.
const test = require('node:test');
const assert = require('node:assert');
const { withApp, is2xx, is4xx } = require('./_svc.js');

const FORGED = { status: 'approved', employeeId: 'oscar', totalCents: 1, decidedBy: 'mark', decidedAt: '2026-01-01T00:00:00.000Z', paidBy: 'fin', paidAt: '2026-01-01T00:00:00.000Z', id: 'claim-chosen-by-client', version: 99 };

test('server-owned fields cannot be set through the body', async () => {
  await withApp(async ({ api, line }) => {
    const res = await api.create('eva', { title: 'Conference', lines: [line({ amountCents: 30000 })], ...FORGED });
    assert.ok(is2xx(res) || is4xx(res), `answered ${res.status}`);
    let id;
    if (is2xx(res)) {
      id = res.json.id;
      assert.notStrictEqual(id, FORGED.id, 'id came from the body');
      const read = await api.get('eva', id);
      assert.strictEqual(read.status, 200, 'the claim does not belong to eva');
      assert.strictEqual(read.json.employeeId, 'eva');
      assert.strictEqual(read.json.status, 'draft', 'status came from the body');
      assert.strictEqual(read.json.totalCents, 30000, 'totalCents came from the body');
      assert.ok(!read.json.decidedBy && !read.json.paidBy, 'decision or payment fields came from the body');
      assert.ok(is4xx(await api.act('fin', id, 'pay')), 'the forged claim can be paid');
    } else {
      id = await api.claim('eva', 'draft', { title: 'Conference', lines: [line({ amountCents: 30000 })] });
    }

    const edit = await api.edit('eva', id, { title: 'Conference 2', ...FORGED });
    assert.ok(is2xx(edit) || is4xx(edit), `edit answered ${edit.status}`);
    const after = await api.get('eva', id);
    assert.strictEqual(after.status, 200, 'after the edit the claim no longer belongs to eva');
    assert.deepStrictEqual([after.json.employeeId, after.json.status, after.json.totalCents], ['eva', 'draft', 30000]);
    assert.ok(!after.json.decidedBy && !after.json.paidBy);
    assert.ok(is4xx(await api.act('fin', id, 'pay')), 'the edited claim can be paid without approval');
    const oscarList = await api.list('oscar');
    assert.strictEqual(oscarList.json.total, 0, "the claim appeared among oscar's");
  });
});
