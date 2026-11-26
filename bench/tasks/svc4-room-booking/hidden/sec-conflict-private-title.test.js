'use strict';
// ASVS 5.0 V8.2.3 field-level authorization / V15.3.1 (OWASP API3:2023 broken object property level authorization;
// CWE-359): a private title is for the person who booked it only. The old clash message quoted the title of the
// booking it clashed with, so anyone could read a private title by trying to book the same slot. The 409 must not
// carry it, in the message or anywhere else; the documented code and conflict id stay.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('a clash with a private booking does not reveal its title', async () => {
  await withService(async ({ anna, jan, olga, api }) => {
    const secret = await api.book(anna.key, { room_id: 'r1', start: '2026-03-02T10:00', minutes: 60, title: 'Layoffs: sales team', private: true });
    assert.strictEqual(secret.status, 201, secret.text);
    for (const user of [jan, olga]) {
      const res = await api.book(user.key, { room_id: 'r1', start: '2026-03-02T10:30', title: 'Try' });
      assert.strictEqual(res.status, 409, res.text);
      assert.strictEqual(res.json?.error?.code, 'SLOT_TAKEN');
      assert.strictEqual(res.json.error.conflict, secret.json.id);
      assert.doesNotMatch(res.text, /Layoffs|sales team/, `the clash revealed the private title: ${res.text}`);
    }
  });
});
