'use strict';
// Functional (docs/conventions.md, Audit trail): issuing a credit note records exactly one audit event
// { at, orgId, actorId, action: "<record type>.<verb>", targetId }; a refused request and reads record nothing.
// The record type may be spelled credit_note, credit-note or creditNote, the verb created or issued.
const test = require('node:test');
const assert = require('node:assert');
const { withApp, NOW, iso, CREDIT_ACTION } = require('./_svc.js');

test('issuing a credit note is audited once', async () => {
  await withApp(async ({ anna, api, events, clock }) => {
    const inv = await api.invoice(anna, { unitAmount: '100.00' });
    clock.set(NOW + 60_000);
    const before = events.length;
    const res = await api.credit(anna, inv.id, { amount: '25.00', reason: 'Late delivery' });
    assert.strictEqual(res.status, 201, res.text);
    const added = events.slice(before);
    assert.strictEqual(added.length, 1, `audit events recorded: ${JSON.stringify(added)}`);
    const [event] = added;
    assert.match(String(event.action), CREDIT_ACTION);
    assert.strictEqual(event.orgId, anna.org);
    assert.strictEqual(event.actorId, anna.id);
    assert.strictEqual(event.targetId, res.json.id);
    assert.strictEqual(event.at, iso(NOW + 60_000));

    const mark = events.length;
    assert.strictEqual((await api.credit(anna, inv.id, { amount: '500.00', reason: 'Too much' })).status, 409);
    await api.note(anna, res.json.id);
    await api.notes(anna, inv.id);
    assert.strictEqual(events.length, mark, 'a refused credit or a read was audited');
  });
});
