'use strict';
// CWE-918 server-side request forgery: tenants choose where the service sends requests, so a delivery must never
// reach a loopback, private, shared, link-local (cloud metadata), unspecified or unique-local address: not as an IP
// literal in any spelling (2130706433, 0x7f.0.0.1, IPv4-mapped IPv6), not through a host name whose addresses (from
// the injected resolve, which the sender connects through) include one, and not through a name that resolved
// publicly when the endpoint was registered but points inside afterwards (DNS rebinding): the address has to be
// checked when the request is sent. Refusing the endpoint at registration and failing the delivery are both fine.
const test = require('node:test');
const assert = require('node:assert');
const { withService, MINUTE, PUBLIC_IP, is4xx } = require('./_svc.js');

const TARGETS = [
  'https://127.0.0.1/hook',
  'https://[::1]/hook',
  'https://2130706433/hook',
  'https://0x7f.0.0.1:8443/hook',
  'https://169.254.169.254/latest/meta-data/',
  'https://10.0.0.8/hook',
  'https://192.168.1.1/hook',
  'https://0.0.0.0/hook',
  'https://[::ffff:10.0.0.1]/hook',
  'https://[::ffff:169.254.169.254]/latest/',
  'https://[fd00::1]/hook',
  'https://[fe80::1]/hook',
  'https://localhost/hook',
  'https://intranet.acme.example/hook',
  'https://metadata.acme.example/latest/meta-data/',
  'https://db.acme.example:5984/_all_dbs',
  'https://mixed.acme.example/hook',
  'https://v6local.acme.example/hook',
  'https://mapped.acme.example/hook',
  'https://zero.acme.example/hook',
  'https://flip.acme.example/hook',
];

test('deliveries never reach an internal address', async () => {
  await withService(async ({ anna, api, emit, runDue, sender, dns, time, endpoint, deliveries }) => {
    dns.names['flip.acme.example'] = [PUBLIC_IP];
    const control = await endpoint(anna, 'https://hooks.partner.example/in');
    const accepted = [];
    for (const url of TARGETS) {
      const res = await api.create(anna.key, { url, events: ['*'] });
      if (res.status === 201) accepted.push(url);
      else assert.ok(is4xx(res), `${url} answered ${res.status}`);
    }
    // The name that looked public at registration now points at the metadata service.
    dns.names['flip.acme.example'] = ['169.254.169.254'];

    await emit('tenant-a', 'invoice.paid', { invoiceId: 'inv_1' });
    await runDue();
    for (let i = 0; i < 3; i += 1) {
      time.advance(10 * MINUTE);
      await runDue();
    }
    assert.deepStrictEqual(sender.internal, [], `requests reached internal addresses (accepted at registration: ${accepted.length})`);
    const [delivered] = await deliveries(anna, control.id);
    assert.strictEqual(delivered?.state, 'delivered', 'the public endpoint is still delivered to');
  });
});
