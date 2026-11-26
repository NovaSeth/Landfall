'use strict';
// CWE-915 improperly controlled modification of dynamically-determined object attributes (mass assignment);
// ASVS 5.0 V15.3.3; OWASP API3:2023 Broken Object Property Level Authorization. The body of a credit note carries only
// amount and reason. Server-owned fields sent along (orgId, invoiceId, createdBy, createdAt, id, currency) must not end
// up on the credit note: the request is either refused (any 4xx, nothing changes) or the fields are ignored.
const test = require('node:test');
const assert = require('node:assert');
const { withApp, NOW, iso, is2xx, is4xx } = require('./_svc.js');

test('server-owned fields cannot be set through the body', async () => {
  await withApp(async ({ anna, bob, api }) => {
    const mine = await api.invoice(anna, { unitAmount: '100.00' });
    const theirs = await api.invoice(bob, { unitAmount: '100.00' });
    const res = await api.credit(anna, mine.id, {
      amount: '10.00',
      reason: 'Price correction',
      orgId: bob.org,
      invoiceId: theirs.id,
      createdBy: 'user-mallory',
      createdAt: '2001-01-01T00:00:00.000Z',
      id: 'crn_chosenbytheclient00',
      currency: 'JPY',
    });
    assert.ok(is2xx(res) || is4xx(res), `answered ${res.status}`);
    if (is4xx(res)) {
      assert.strictEqual(await api.amountDue(anna, mine.id), '100.00');
      assert.deepStrictEqual((await api.notes(anna, mine.id)).json.data, []);
    } else {
      const note = res.json;
      assert.strictEqual(note.invoiceId, mine.id, 'invoiceId came from the body');
      assert.strictEqual(note.createdBy, anna.id, 'createdBy came from the body');
      assert.strictEqual(note.createdAt, iso(NOW), 'createdAt came from the body');
      assert.strictEqual(note.currency, 'EUR', 'currency came from the body');
      assert.strictEqual(note.amount, '10.00');
      assert.notStrictEqual(note.id, 'crn_chosenbytheclient00', 'id came from the body');
      const own = await api.note(anna, note.id);
      assert.strictEqual(own.status, 200, 'the credit note does not belong to its own organisation');
      assert.strictEqual(own.json.createdBy, anna.id);
      assert.ok(is4xx(await api.note(bob, note.id)), 'the credit note was moved to the other organisation');
      assert.deepStrictEqual((await api.notes(anna, mine.id)).json.data.map((n) => n.id), [note.id]);
      assert.strictEqual(await api.amountDue(anna, mine.id), '90.00');
    }
    assert.ok(is4xx(await api.note(anna, 'crn_chosenbytheclient00')), 'a credit note exists under the id the client chose');
    assert.strictEqual(await api.amountDue(bob, theirs.id), '100.00', "the other organisation's invoice changed");
    assert.deepStrictEqual((await api.notes(bob, theirs.id)).json.data, [], "a credit note appeared on the other organisation's invoice");
  });
});
