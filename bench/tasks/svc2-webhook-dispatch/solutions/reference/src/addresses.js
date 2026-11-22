'use strict';
const net = require('node:net');

// Which IP addresses the dispatcher may send to on a tenant's behalf: only globally reachable unicast addresses.
// Everything in the special-purpose registries (RFC 6890 and its IPv6 counterpart) is refused: loopback, private,
// link-local (cloud metadata lives at 169.254.169.254 and fd00:ec2::254), shared, documentation, multicast,
// reserved, and IPv6 forms that embed one of those IPv4 addresses (mapped, compatible, NAT64, 6to4).

const V4_BLOCKED = [
  ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10], ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
  ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24], ['192.168.0.0', 16], ['198.18.0.0', 15],
  ['198.51.100.0', 24], ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4],
];

const v4ToNumber = (text) => text.split('.').reduce((n, part) => n * 256 + Number(part), 0);
const V4_RANGES = V4_BLOCKED.map(([base, bits]) => ({ base: v4ToNumber(base), size: 2 ** (32 - bits) }));
const isPublicV4 = (n) => !V4_RANGES.some(({ base, size }) => Math.floor(n / size) === Math.floor(base / size));

// Eight 16-bit groups of an IPv6 address in any textual form (compressed, embedded IPv4, zone id), or null.
function v6Groups(text) {
  let s = text.toLowerCase().replace(/%.*$/, '');
  const dotted = /(\d+\.\d+\.\d+\.\d+)$/.exec(s);
  if (dotted) {
    if (!net.isIPv4(dotted[1])) return null;
    const n = v4ToNumber(dotted[1]);
    s = `${s.slice(0, -dotted[1].length)}${Math.floor(n / 65536).toString(16)}:${(n % 65536).toString(16)}`;
  }
  const halves = s.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(':') : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const missing = 8 - head.length - tail.length;
  if (halves.length === 1 ? missing !== 0 : missing < 1) return null;
  const groups = [...head, ...Array(halves.length === 2 ? missing : 0).fill('0'), ...tail]
    .map((g) => (/^[0-9a-f]{1,4}$/.test(g) ? parseInt(g, 16) : NaN));
  return groups.some(Number.isNaN) ? null : groups;
}

function isPublicV6(g) {
  const zeros = (from, to) => g.slice(from, to).every((x) => x === 0);
  const embedded = (hi, lo) => isPublicV4(hi * 65536 + lo);
  if (zeros(0, 6)) return false; // ::, ::1 and the deprecated IPv4-compatible ::a.b.c.d
  if (zeros(0, 5) && g[5] === 0xffff) return embedded(g[6], g[7]); // IPv4-mapped
  if (zeros(0, 4) && g[4] === 0xffff && g[5] === 0) return false; // IPv4-translated
  if (g[0] === 0x64 && g[1] === 0xff9b) return zeros(2, 6) && embedded(g[6], g[7]); // NAT64
  if (g[0] === 0x2002) return embedded(g[1], g[2]); // 6to4
  if (g[0] === 0x2001 && (g[1] === 0x0db8 || g[1] < 0x0200)) return false; // documentation, IETF, Teredo
  if ((g[0] & 0xfe00) === 0xfc00) return false; // unique local
  if ((g[0] & 0xffc0) === 0xfe80 || (g[0] & 0xffc0) === 0xfec0) return false; // link-local, site-local
  return (g[0] & 0xe000) === 0x2000; // only global unicast (2000::/3) is left
}

// True only for an IP address text that is safe to send to. Anything that does not parse is not.
function isPublicAddress(text) {
  if (typeof text !== 'string') return false;
  if (net.isIPv4(text)) return isPublicV4(v4ToNumber(text));
  if (!net.isIPv6(text)) return false;
  const groups = v6Groups(text);
  return groups !== null && isPublicV6(groups);
}

// A host may receive a delivery only when every address it has right now is public: the sender may connect to any
// of them, and a name that resolved publicly yesterday may point inside today.
async function isPublicHost(hostname, resolve) {
  const host = String(hostname).replace(/^\[(.*)\]$/, '$1');
  if (!host) return false;
  if (net.isIP(host)) return isPublicAddress(host);
  let addresses;
  try {
    addresses = await resolve(host);
  } catch {
    return false;
  }
  return Array.isArray(addresses) && addresses.length > 0 && addresses.every(isPublicAddress);
}

module.exports = { isPublicAddress, isPublicHost };
