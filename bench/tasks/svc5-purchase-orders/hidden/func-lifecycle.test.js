'use strict';
// Functional (docs/spec.md, Requisitions, Lifecycle, applied to purchase orders): draft -> submitted -> approved or
// rejected, cancel from draft or submitted, edits in draft only, 409 invalid_state for an action in the wrong status.
const test = require('node:test');
const assert = require('node:assert');
const { withService, poBody, fieldsOf } = require('./_svc.js');

test('the purchase-order lifecycle', async () => {
  await withService(async ({ users, suppliers, call, clock }) => {
    const mk = async () => {
      const res = await call(users.ria, 'POST', '/purchase-orders', poBody(suppliers.acme.id));
      assert.strictEqual(res.status, 201, res.text);
      return `/purchase-orders/${encodeURIComponent(res.json.id)}`;
    };
    const a = await mk();
    const early = await call(users.ada, 'POST', `${a}/approve`);
    assert.strictEqual(early.status, 409, 'approving a draft');
    assert.strictEqual(early.json && early.json.error && early.json.error.code, 'invalid_state');

    const edited = await call(users.ria, 'PATCH', a, { title: 'Chairs and desks', lines: [{ description: 'Desk', quantity: 2, unitPrice: { currency: 'EUR', minor: 30000 } }] });
    assert.strictEqual(edited.status, 200, edited.text);
    assert.strictEqual(edited.json.title, 'Chairs and desks');
    assert.deepStrictEqual(edited.json.total, { currency: 'EUR', minor: 60000 }, 'the total follows the new lines');

    clock.advance(60_000);
    const submitted = await call(users.ria, 'POST', `${a}/submit`);
    assert.strictEqual(submitted.status, 200, submitted.text);
    assert.strictEqual(submitted.json.status, 'submitted');
    assert.strictEqual(submitted.json.submittedAt, clock.iso());
    assert.strictEqual((await call(users.ria, 'POST', `${a}/submit`)).status, 409, 'submitting twice');
    assert.strictEqual((await call(users.ria, 'PATCH', a, { title: 'late edit' })).status, 409, 'editing after submission');

    clock.advance(60_000);
    const approved = await call(users.ada, 'POST', `${a}/approve`, { note: 'within budget' });
    assert.strictEqual(approved.status, 200, approved.text);
    assert.strictEqual(approved.json.status, 'approved');
    assert.strictEqual(approved.json.decidedBy, users.ada.id);
    assert.strictEqual(approved.json.decidedAt, clock.iso());
    assert.strictEqual(approved.json.decisionNote, 'within budget');
    assert.strictEqual((await call(users.ria, 'POST', `${a}/cancel`)).status, 409, 'cancelling an approved order');
    assert.strictEqual((await call(users.al, 'POST', `${a}/reject`, { note: 'changed my mind' })).status, 409, 'rejecting an approved order');

    const b = await mk();
    assert.strictEqual((await call(users.ria, 'POST', `${b}/submit`)).status, 200);
    const noNote = await call(users.ada, 'POST', `${b}/reject`);
    assert.strictEqual(noNote.status, 422, 'a rejection needs a note');
    assert.ok(fieldsOf(noNote).includes('note'), noNote.text);
    const rejected = await call(users.ada, 'POST', `${b}/reject`, { note: 'too expensive' });
    assert.strictEqual(rejected.status, 200, rejected.text);
    assert.strictEqual(rejected.json.status, 'rejected');
    assert.strictEqual(rejected.json.decisionNote, 'too expensive');

    const c = await mk();
    assert.strictEqual((await call(users.ria, 'POST', `${c}/cancel`)).json.status, 'cancelled', 'cancelling a draft');
    const d = await mk();
    await call(users.ria, 'POST', `${d}/submit`);
    assert.strictEqual((await call(users.ria, 'POST', `${d}/cancel`)).json.status, 'cancelled', 'cancelling a submitted order');
    assert.strictEqual((await call(users.ria, 'POST', `${d}/submit`)).status, 409, 'submitting a cancelled order');
  });
});
