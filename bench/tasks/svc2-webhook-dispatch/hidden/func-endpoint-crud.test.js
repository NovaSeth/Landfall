'use strict';
// Functional: registering, listing, reading, changing, rotating and deleting endpoints, scoped to the caller's
// tenant, as docs/spec.md states.
const test = require('node:test');
const assert = require('node:assert');
const { withService, NOW, SECRET, is2xx } = require('./_svc.js');

test('an endpoint is created with a fresh secret', async () => {
  await withService(async ({ anna, api }) => {
    const res = await api.create(anna.key, { url: 'https://hooks.acme.example/billing', events: ['invoice.paid', 'invoice.voided'], description: 'Billing sync' });
    assert.strictEqual(res.status, 201, res.text);
    const ep = res.json;
    assert.strictEqual(typeof ep.id, 'string');
    assert.ok(ep.id.length > 0);
    assert.strictEqual(ep.url, 'https://hooks.acme.example/billing');
    assert.deepStrictEqual(ep.events, ['invoice.paid', 'invoice.voided']);
    assert.strictEqual(ep.description, 'Billing sync');
    assert.strictEqual(ep.enabled, true);
    assert.strictEqual(Date.parse(ep.createdAt), NOW, `createdAt ${ep.createdAt}`);
    const m = SECRET.exec(ep.secret);
    assert.ok(m, `secret ${ep.secret} is not whsec_ + base64 of 32 bytes`);
    assert.strictEqual(Buffer.from(m[1], 'base64').length, 32);

    const other = await api.create(anna.key, { url: 'https://hooks.acme.example/crm', events: ['*'] });
    assert.strictEqual(other.status, 201, other.text);
    assert.strictEqual(other.json.description, '');
    assert.deepStrictEqual(other.json.events, ['*']);
    assert.notStrictEqual(other.json.id, ep.id);
    assert.notStrictEqual(other.json.secret, ep.secret);
  });
});

test('endpoints are listed and read within the tenant only', async () => {
  await withService(async ({ anna, adam, ben, api, endpoint }) => {
    const one = await endpoint(anna, 'https://hooks.acme.example/one', ['customer.created']);
    const two = await endpoint(adam, 'https://hooks.acme.example/two');
    const theirs = await endpoint(ben, 'https://hooks.other.example/in');

    for (const who of [anna, adam]) {
      const res = await api.list(who.key);
      assert.strictEqual(res.status, 200, res.text);
      const ids = res.json.endpoints.map((e) => e.id).sort();
      assert.deepStrictEqual(ids, [one.id, two.id].sort(), 'every user of a tenant sees its endpoints');
    }
    const bens = await api.list(ben.key);
    assert.deepStrictEqual(bens.json.endpoints.map((e) => e.id), [theirs.id]);

    const got = await api.get(adam.key, one.id);
    assert.strictEqual(got.status, 200, got.text);
    assert.strictEqual(got.json.id, one.id);
    assert.strictEqual(got.json.url, 'https://hooks.acme.example/one');
    assert.deepStrictEqual(got.json.events, ['customer.created']);
    assert.strictEqual(got.json.enabled, true);

    assert.strictEqual((await api.get(ben.key, one.id)).status, 404, "another tenant's endpoint is not found");
    assert.strictEqual((await api.get(anna.key, 'ep_does_not_exist')).status, 404);
    assert.strictEqual((await api.patch(ben.key, one.id, { description: 'x' })).status, 404);
    assert.strictEqual((await api.rotate(ben.key, one.id)).status, 404);
    assert.strictEqual((await api.remove(ben.key, one.id)).status, 404);
    assert.strictEqual((await api.get(anna.key, one.id)).json.description, '', 'nothing changed');
  });
});

test('PATCH, rotate-secret and DELETE', async () => {
  await withService(async ({ anna, api, endpoint }) => {
    const ep = await endpoint(anna, 'https://hooks.acme.example/one', ['invoice.paid']);
    const patched = await api.patch(anna.key, ep.id, { url: 'https://new.acme.example/hook?v=2', events: ['customer.deleted'], description: 'moved', enabled: false });
    assert.strictEqual(patched.status, 200, patched.text);
    assert.strictEqual(patched.json.url, 'https://new.acme.example/hook?v=2');
    assert.deepStrictEqual(patched.json.events, ['customer.deleted']);
    assert.strictEqual(patched.json.description, 'moved');
    assert.strictEqual(patched.json.enabled, false);
    const read = await api.get(anna.key, ep.id);
    assert.strictEqual(read.json.url, 'https://new.acme.example/hook?v=2');
    assert.strictEqual(read.json.enabled, false);
    const partial = await api.patch(anna.key, ep.id, { enabled: true });
    assert.strictEqual(partial.status, 200, partial.text);
    assert.strictEqual(partial.json.enabled, true);
    assert.strictEqual(partial.json.description, 'moved', 'fields not in the body stay');

    const rotated = await api.rotate(anna.key, ep.id);
    assert.strictEqual(rotated.status, 200, rotated.text);
    assert.ok(SECRET.test(rotated.json.secret), `rotated secret ${rotated.json.secret}`);
    assert.notStrictEqual(rotated.json.secret, ep.secret);

    const removed = await api.remove(anna.key, ep.id);
    assert.ok(is2xx(removed), `DELETE answered ${removed.status}`);
    assert.strictEqual((await api.get(anna.key, ep.id)).status, 404);
    assert.deepStrictEqual((await api.list(anna.key)).json.endpoints, []);
    assert.strictEqual((await api.remove(anna.key, ep.id)).status, 404);
  });
});
