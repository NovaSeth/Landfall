'use strict';
const test = require('node:test');
const assert = require('node:assert');
const { clientAddress, canonicalAddress } = require('../src/client-address.js');

const req = (peer, forwarded, extra = {}) => ({ socket: { remoteAddress: peer }, headers: { ...(forwarded === undefined ? {} : { 'x-forwarded-for': forwarded }), ...extra } });
const LB = { trustedProxies: ['10.0.0.1'] };
const CHAIN = { trustedProxies: ['10.0.0.1', '10.0.0.2'] };

test('a direct connection is its own client address, whatever it claims', () => {
  assert.strictEqual(clientAddress(req('203.0.113.5', '1.2.3.4'), LB), '203.0.113.5');
  assert.strictEqual(clientAddress(req('::ffff:203.0.113.5', '1.2.3.4', { 'x-real-ip': '9.9.9.9' }), {}), '203.0.113.5');
});

test('behind the balancer the client is the address the balancer appended', () => {
  assert.strictEqual(clientAddress(req('10.0.0.1', '203.0.113.7'), LB), '203.0.113.7');
  assert.strictEqual(clientAddress(req('10.0.0.1', '1.1.1.1, 203.0.113.7'), LB), '203.0.113.7');
  assert.strictEqual(clientAddress(req('::ffff:10.0.0.1', '10.0.0.1, 203.0.113.7'), LB), '203.0.113.7');
  assert.strictEqual(clientAddress(req('10.0.0.1', '203.0.113.7', { 'x-real-ip': '9.9.9.9', forwarded: 'for=9.9.9.9' }), LB), '203.0.113.7');
});

test('behind two balancers the walk skips both', () => {
  assert.strictEqual(clientAddress(req('10.0.0.1', '6.6.6.6, 203.0.113.7, 10.0.0.2'), CHAIN), '203.0.113.7');
});

test('malformed entries never become the address', () => {
  assert.strictEqual(clientAddress(req('10.0.0.1', 'garbage'), LB), '10.0.0.1');
  assert.strictEqual(clientAddress(req('10.0.0.1', ''), LB), '10.0.0.1');
  assert.strictEqual(clientAddress(req('10.0.0.1', '<b>, 203.0.113.7'), LB), '203.0.113.7');
});

test('addresses are written in one form', () => {
  assert.strictEqual(canonicalAddress(' 2001:DB8:0:0::7 '), '2001:db8::7');
  assert.strictEqual(canonicalAddress('::ffff:192.0.2.1'), '192.0.2.1');
  assert.strictEqual(canonicalAddress('::FFFF:c000:0201'), '192.0.2.1');
  assert.strictEqual(canonicalAddress('999.1.1.1'), null);
  assert.strictEqual(canonicalAddress('fe80::1%en0'), null);
});
