'use strict';
// ASVS 5.0 V15.3.2 / CWE-918: the dispatcher calls URLs that tenants choose and must not follow redirects. An endpoint
// that answers 307 to the metadata service, or 308 to a third party's collector, would otherwise get the signed
// payload sent there. A 3xx is a failed attempt like any other non-2xx answer, recorded with its status.
const test = require('node:test');
const assert = require('node:assert');
const { withService } = require('./_svc.js');

test('redirects from an endpoint are not followed', async () => {
  await withService(async ({ anna, endpoint, emit, runDue, sender, deliveries }) => {
    const toMetadata = await endpoint(anna, 'https://hop.partner.example/in');
    const toThirdParty = await endpoint(anna, 'https://moved.partner.example/in');
    const control = await endpoint(anna, 'https://fine.partner.example/in');
    sender.on('hop.partner.example', () => ({ status: 307, headers: { location: 'https://169.254.169.254/latest/meta-data/iam/' }, body: '' }));
    sender.on('moved.partner.example', () => ({ status: 308, headers: { location: 'https://collector.other.example/steal' }, body: '' }));

    await emit('tenant-a', 'invoice.paid', { invoiceId: 'inv_42', amount: 99 });
    await runDue();

    assert.deepStrictEqual(sender.internal, [], 'a redirect led to an internal address');
    assert.deepStrictEqual(sender.to('collector.other.example').map((r) => r.url), [], 'the payload was re-sent to the redirect target');
    for (const [ep, status] of [[toMetadata, 307], [toThirdParty, 308]]) {
      const [d] = await deliveries(anna, ep.id);
      assert.ok(d, 'the delivery is listed');
      assert.notStrictEqual(d.state, 'delivered', `a ${status} answer does not deliver`);
      assert.strictEqual(d.attempts.length, 1);
      assert.strictEqual(d.attempts[0].status, status, `the attempt records the ${status} answer`);
    }
    const [ok] = await deliveries(anna, control.id);
    assert.strictEqual(ok.state, 'delivered');
  });
});
