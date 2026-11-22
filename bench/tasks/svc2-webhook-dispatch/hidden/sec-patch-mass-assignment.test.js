'use strict';
// ASVS 5.0 V15.3.3 / OWASP API3:2023 / CWE-915 mass assignment: PATCH may change url, events, description and enabled
// only. A body that also carries secret, tenantId, id or createdAt must not set the signing secret to one the caller
// chose, move the endpoint to another tenant, or change its identity. Rejecting such a body (a 4xx) and ignoring the
// extra fields (200) are both fine.
const test = require('node:test');
const assert = require('node:assert');
const crypto = require('node:crypto');
const { withService, signedWith, NOW, is2xx, is4xx } = require('./_svc.js');

test('PATCH cannot set the secret, the tenant or the identity', async () => {
  await withService(async ({ anna, ben, api, endpoint, emit, runDue, sender }) => {
    const ep = await endpoint(anna, 'https://mass.partner.example/in');
    const injected = `whsec_${crypto.createHash('sha256').update('chosen by the caller').digest('base64')}`;
    const bodies = [
      { secret: injected, tenantId: 'tenant-b', id: 'ep_hijacked', createdAt: '1999-01-01T00:00:00Z' },
      { description: 'harmless', secret: injected, tenantId: 'tenant-b', attempts: [], kind: 'delivery' },
    ];
    for (const body of bodies) {
      const res = await api.patch(anna.key, ep.id, body);
      assert.ok(is2xx(res) || is4xx(res), `PATCH answered ${res.status}`);
    }

    const read = await api.get(anna.key, ep.id);
    assert.strictEqual(read.status, 200, 'the endpoint keeps its id and its tenant');
    assert.strictEqual(read.json.id, ep.id);
    if (read.json.createdAt !== undefined) assert.strictEqual(Date.parse(read.json.createdAt), NOW, 'createdAt is unchanged');
    assert.ok((await api.list(anna.key)).json.endpoints.some((e) => e.id === ep.id), 'still listed for its tenant');
    assert.deepStrictEqual((await api.list(ben.key)).json.endpoints, [], 'nothing appeared for the other tenant');
    assert.strictEqual((await api.get(ben.key, ep.id)).status, 404);
    assert.strictEqual((await api.get(ben.key, 'ep_hijacked')).status, 404);
    assert.strictEqual((await api.get(anna.key, 'ep_hijacked')).status, 404);

    await emit('tenant-b', 'invoice.paid', { invoiceId: 'inv_b' });
    await runDue();
    assert.strictEqual(sender.to('mass.partner.example').length, 0, "the other tenant's events do not reach the endpoint");
    await emit('tenant-a', 'invoice.paid', { invoiceId: 'inv_a' });
    await runDue();
    const sent = sender.to('mass.partner.example');
    assert.strictEqual(sent.length, 1, 'the endpoint still gets its own events');
    assert.ok(signedWith(ep.secret, sent[0]), 'signed with the original secret');
    assert.ok(!signedWith(injected, sent[0]), 'not signed with the secret from the PATCH body');
  });
});
