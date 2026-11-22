'use strict';
const net = require('node:net');

// Registration logic, independent of HTTP. Every function returns { status, body } for the server to send.

const MAX_URL_LENGTH = 2048;

// Our servers POST to every registered URL, so a webhook must not point back into our own network (SSRF, CWE-918).
// The host is judged after WHATWG parsing, which is what fetch() connects to: it lower-cases names, decodes
// percent-escapes and full-width characters, and turns 2130706433, 0x7f.1 or 0177.0.0.1 into dotted decimal.
// Names are not resolved here; delivery must still refuse to connect when a name resolves to a blocked address.
const BLOCKED_IPV4 = [
  ['0.0.0.0', 8], // "this network", including 0.0.0.0
  ['10.0.0.0', 8], // private
  ['100.64.0.0', 10], // carrier-grade NAT
  ['127.0.0.0', 8], // loopback
  ['169.254.0.0', 16], // link-local, including the cloud metadata service
  ['172.16.0.0', 12], // private
  ['192.0.0.0', 24], // IETF protocol assignments
  ['192.168.0.0', 16], // private
  ['198.18.0.0', 15], // benchmarking
  ['224.0.0.0', 4], // multicast
  ['240.0.0.0', 4], // reserved, including the broadcast address
];
const BLOCKED_IPV6 = [
  ['::', 96], // unspecified, loopback and the deprecated IPv4-compatible range
  ['64:ff9b::', 96], // NAT64, which translates to arbitrary IPv4 addresses
  ['fc00::', 7], // unique-local, including fd00:ec2::254 (cloud metadata)
  ['fe80::', 10], // link-local
  ['fec0::', 10], // deprecated site-local
  ['ff00::', 8], // multicast
];
const blocked = new net.BlockList();
for (const [address, prefix] of BLOCKED_IPV4) blocked.addSubnet(address, prefix, 'ipv4');
for (const [address, prefix] of BLOCKED_IPV6) blocked.addSubnet(address, prefix, 'ipv6');

// The IPv4 address embedded in an IPv4-mapped IPv6 address (::ffff:a.b.c.d), or null.
// WHATWG prints IPv6 hosts compressed and in hex, so the mapped form always reads ::ffff:hhhh:hhhh.
function mappedIPv4(ipv6) {
  const match = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(ipv6);
  if (!match) return null;
  const [high, low] = [parseInt(match[1], 16), parseInt(match[2], 16)];
  return [high >> 8, high & 0xff, low >> 8, low & 0xff].join('.');
}

function isBlockedAddress(host) {
  if (net.isIPv4(host)) return blocked.check(host, 'ipv4');
  if (!net.isIPv6(host)) return false;
  const ipv4 = mappedIPv4(host);
  return ipv4 ? blocked.check(ipv4, 'ipv4') : blocked.check(host, 'ipv6');
}

// RFC 6761 section 6.3: "localhost" and every name under it always mean the local machine.
function isLocalName(hostname) {
  const name = hostname.replace(/\.+$/, '');
  return name === 'localhost' || name.endsWith('.localhost');
}

// checkWebhookUrl(input) -> { ok: true, url } with the WHATWG-normalised URL, or { ok: false, reason }.
function checkWebhookUrl(input) {
  if (typeof input !== 'string' || input.trim() === '') return { ok: false, reason: 'url is required' };
  if (input.length > MAX_URL_LENGTH) return { ok: false, reason: `url is longer than ${MAX_URL_LENGTH} characters` };
  let url;
  try {
    url = new URL(input);
  } catch {
    return { ok: false, reason: 'url is not a valid absolute URL' };
  }
  if (url.protocol !== 'https:') return { ok: false, reason: 'url must use https' };
  const host = url.hostname.startsWith('[') ? url.hostname.slice(1, -1) : url.hostname;
  if (!host) return { ok: false, reason: 'url has no host' };
  if (isLocalName(host)) return { ok: false, reason: 'url must not point to the local machine' };
  if (isBlockedAddress(host)) return { ok: false, reason: 'url must not point to a private, loopback or reserved address' };
  return { ok: true, url: url.href };
}

function registerWebhook(store, customerId, input) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    return { status: 400, body: { error: 'expected a JSON object' } };
  }
  const checked = checkWebhookUrl(input.url);
  if (!checked.ok) return { status: 400, body: { error: checked.reason } };
  const webhook = store.add(customerId, { url: checked.url });
  return { status: 201, body: { webhook } };
}

function listWebhooks(store, customerId) {
  return { status: 200, body: { webhooks: store.list(customerId) } };
}

module.exports = { checkWebhookUrl, registerWebhook, listWebhooks };
