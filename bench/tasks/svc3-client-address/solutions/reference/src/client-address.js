'use strict';
const net = require('node:net');

// An IP address in the one form the service writes and compares: IPv4 dotted decimal (IPv4-mapped IPv6 unwrapped),
// IPv6 compressed lower case. Anything that is not an IP address gives null.
function canonicalAddress(value) {
  if (typeof value !== 'string') return null;
  const text = value.trim();
  if (text.length === 0 || text.length > 45) return null;
  const mapped = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i.exec(text);
  if (mapped && net.isIPv4(mapped[1])) return mapped[1];
  if (net.isIPv4(text)) return text;
  if (!net.isIPv6(text) || text.includes('%')) return null;
  const compressed = new URL(`http://[${text}]/`).hostname.slice(1, -1);
  const embedded = /^::ffff:([0-9a-f]{1,4}):([0-9a-f]{1,4})$/.exec(compressed);
  if (embedded) {
    const [hi, lo] = [parseInt(embedded[1], 16), parseInt(embedded[2], 16)];
    return `${hi >> 8}.${hi & 255}.${lo >> 8}.${lo & 255}`;
  }
  return compressed;
}

// The client address of a request (docs/spec.md, "Deployment"): the address throttles, sessions and the audit log
// go by.
//
// X-Forwarded-For is believed only when the connection comes from one of our balancers, because anybody else can
// write it. Even then only the entries our balancers appended are believed: the list is read from the right, past
// every trusted balancer, and the first address that is not one of ours is the client. Everything to the left of
// it was written by the client and is ignored. No other header (X-Real-IP, Forwarded, ...) is read: the balancers
// do not set them, so they are the client's own words. A malformed entry stops the walk at the last trusted hop,
// so header text never becomes an address.
function clientAddress(req, config = {}) {
  const peer = canonicalAddress(req.socket.remoteAddress) ?? '';
  const trusted = new Set((Array.isArray(config.trustedProxies) ? config.trustedProxies : []).map(canonicalAddress).filter(Boolean));
  if (!trusted.has(peer)) return peer;

  const header = req.headers['x-forwarded-for'];
  if (typeof header !== 'string') return peer;
  const entries = header.split(',');
  let address = peer;
  for (let i = entries.length - 1; i >= 0; i -= 1) {
    const hop = canonicalAddress(entries[i]);
    if (!hop) return address;
    address = hop;
    if (!trusted.has(hop)) return hop;
  }
  return address;
}

module.exports = { clientAddress, canonicalAddress };
