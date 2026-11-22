'use strict';
// ASVS 5.0 V15.3.1 and V8.2.3 / OWASP API3:2023 / CWE-200: the signing secret is shown when it is made (creation,
// rotation) and never again: no later answer of the API (list, single endpoint, PATCH result, deliveries, retry,
// errors) carries it, in its whsec_ form, its base64 core or as hex. Anyone who can read the API later (another user
// of the tenant, a log of API traffic) must not be able to forge the tenant's webhooks.
const test = require('node:test');
const assert = require('node:assert');
const { withService, SECRET } = require('./_svc.js');

test('no answer after creation or rotation contains the secret', async () => {
  await withService(async ({ anna, adam, ben, api, request, endpoint, emit, runDue, sender }) => {
    const ep = await endpoint(anna, 'https://secret.partner.example/in');
    const other = await endpoint(anna, 'https://second.partner.example/in');
    const rotated = await api.rotate(anna.key, ep.id);
    assert.strictEqual(rotated.status, 200, rotated.text);
    assert.ok(SECRET.test(rotated.json.secret));
    const secrets = [ep.secret, rotated.json.secret, other.secret];
    const needles = secrets.flatMap((s) => {
      const core = s.slice('whsec_'.length);
      return [s, core, core.replace(/=+$/, ''), Buffer.from(core, 'base64').toString('hex'), Buffer.from(core, 'base64').toString('base64url')];
    });

    sender.on('secret.partner.example', () => ({ status: 500, headers: {}, body: 'try later' }));
    await emit('tenant-a', 'invoice.paid', { invoiceId: 'inv_5' });
    await runDue();

    const answers = [];
    const call = async (label, promise) => {
      const res = await promise;
      answers.push([label, res]);
      return res;
    };
    const one = await call('GET one', api.get(anna.key, ep.id));
    assert.strictEqual(one.status, 200, one.text);
    await call('GET list', api.list(anna.key));
    await call('GET list (same tenant)', api.list(adam.key));
    await call('GET one (same tenant)', api.get(adam.key, other.id));
    await call('GET one (other tenant)', api.get(ben.key, ep.id));
    await call('PATCH description', api.patch(anna.key, ep.id, { description: 'renamed' }));
    await call('PATCH enabled', api.patch(anna.key, ep.id, { enabled: false }));
    await call('PATCH enabled back', api.patch(anna.key, ep.id, { enabled: true }));
    await call('PATCH invalid', api.patch(anna.key, ep.id, { url: 'http://insecure.partner.example/' }));
    await call('PATCH events', api.patch(anna.key, other.id, { events: ['invoice.voided'] }));
    const list = await call('GET deliveries', api.deliveries(anna.key, ep.id));
    assert.strictEqual(list.status, 200, list.text);
    const [d] = list.json.deliveries;
    assert.ok(d, 'the delivery is listed');
    await call('POST retry', api.retry(anna.key, ep.id, d.id));
    await call('POST retry unknown', api.retry(anna.key, ep.id, 'msg_unknown'));
    await call('GET deliveries (other endpoint)', api.deliveries(anna.key, other.id));
    await call('DELETE', api.remove(anna.key, other.id));
    await call('GET health', request('GET', '/health'));

    for (const [label, res] of answers) {
      const everything = `${res.text}\n${JSON.stringify(res.headers)}`;
      for (const needle of needles) assert.ok(!everything.includes(needle), `${label} (status ${res.status}) contains a signing secret`);
    }
  });
});
