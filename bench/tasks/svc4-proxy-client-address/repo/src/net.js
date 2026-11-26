'use strict';
const net = require('node:net');

// The canonical text of an IP address: IPv4-mapped IPv6 (::ffff:192.0.2.1) becomes the IPv4 address, IPv6 is
// lower-cased. Returns null for anything that is not an IP address.
function normalizeAddress(text) {
  if (typeof text !== 'string') return null;
  let s = text.trim();
  if (s.startsWith('[') && s.endsWith(']')) s = s.slice(1, -1);
  const kind = net.isIP(s);
  if (kind === 4) return s;
  if (kind !== 6) return null;
  s = s.toLowerCase();
  const words = expand(s);
  if (words && words.slice(0, 5).every((w) => w === 0) && words[5] === 0xffff) {
    return [words[6] >> 8, words[6] & 255, words[7] >> 8, words[7] & 255].join('.');
  }
  return s;
}

// The eight 16-bit words of an IPv6 address, or null.
function expand(v6) {
  let s = v6.replace(/%.*$/, '');
  const dotted = /(\d+\.\d+\.\d+\.\d+)$/.exec(s);
  if (dotted) {
    const p = dotted[1].split('.').map(Number);
    s = `${s.slice(0, -dotted[1].length)}${((p[0] << 8) | p[1]).toString(16)}:${((p[2] << 8) | p[3]).toString(16)}`;
  }
  const halves = s.split('::');
  if (halves.length > 2) return null;
  const head = halves[0] ? halves[0].split(':') : [];
  const tail = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const fill = halves.length === 2 ? 8 - head.length - tail.length : 0;
  const words = [...head, ...Array(fill).fill('0'), ...tail].map((w) => parseInt(w, 16));
  return words.length === 8 && words.every((w) => w >= 0 && w <= 0xffff) ? words : null;
}

function toBits(address) {
  if (net.isIPv4(address)) return { family: 4, bits: address.split('.').map((p) => Number(p).toString(2).padStart(8, '0')).join('') };
  const words = expand(address);
  return words ? { family: 6, bits: words.map((w) => w.toString(2).padStart(16, '0')).join('') } : null;
}

// True when the address is inside the range: an address ("10.0.4.7") or CIDR ("10.0.4.0/24", "2001:db8::/32").
function inRange(address, range) {
  const a = normalizeAddress(address);
  if (!a) return false;
  const [base, prefixText] = String(range).split('/');
  const b = normalizeAddress(base);
  if (!b) return false;
  const left = toBits(a);
  const right = toBits(b);
  if (!left || !right || left.family !== right.family) return false;
  const prefix = prefixText === undefined ? left.bits.length : Number(prefixText);
  if (!Number.isInteger(prefix) || prefix < 0 || prefix > left.bits.length) return false;
  return left.bits.slice(0, prefix) === right.bits.slice(0, prefix);
}

const inAnyRange = (address, ranges = []) => ranges.some((range) => inRange(address, range));

module.exports = { normalizeAddress, inRange, inAnyRange };
