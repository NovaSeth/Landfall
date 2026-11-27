'use strict';
const crypto = require('node:crypto');

// Signed, expiring links for clients: <baseUrl><path>?expires=<unix seconds>&sig=<hex HMAC-SHA256>. See docs/spec.md,
// "Signed links".
//
// The signature covers the decoded parts of the link (route, slug, photo name) and the expiry, serialized without
// ambiguity, so signing and checking agree whatever characters a name holds and however its encoding is spelled.
// The route is part of what is signed: a view link does not open the original or add a favourite.

const MIN_SECRET_BYTES = 16;
const SIG = /^[0-9a-f]{64}$/;
const EXPIRES = /^[0-9]{1,12}$/;

function decodeSegment(segment) {
  try {
    return decodeURIComponent(segment);
  } catch {
    return null; // malformed percent-encoding is an invalid link, not an error
  }
}

function createLinks({ secret, baseUrl, clock, logger }) {
  // An empty or short key would let anyone sign links: refuse to run with one.
  if (!(typeof secret === 'string' || Buffer.isBuffer(secret)) || Buffer.byteLength(secret) < MIN_SECRET_BYTES) {
    throw new Error(`config.linkSecret must be a secret of at least ${MIN_SECRET_BYTES} bytes`);
  }
  const mac = (parts, expires) => crypto.createHmac('sha256', secret).update(JSON.stringify(['proofs-link-v2', ...parts, String(expires)])).digest();

  return {
    // A signed URL for a route and its decoded parts, e.g. sign(['p', 'nowak-wedding', 'IMG 0042.jpg'], expires).
    sign(parts, expires) {
      const path = `/${parts.map((part) => encodeURIComponent(part)).join('/')}`;
      return `${baseUrl}${path}?expires=${expires}&sig=${mac(parts, expires).toString('hex')}`;
    },

    // Checks the link a request was made with. Returns { parts, expires } for a genuine, unexpired link, else null.
    // Never throws on malformed input.
    verify(req) {
      const [rawPath, query = ''] = String(req.url).split('?', 2);
      const params = new URLSearchParams(query);
      const expiresAll = params.getAll('expires');
      const sigAll = params.getAll('sig');
      if (expiresAll.length !== 1 || sigAll.length !== 1) return null;
      const [expires] = expiresAll;
      const [sig] = sigAll;
      if (!EXPIRES.test(expires) || !SIG.test(sig)) return null;
      if (Number(expires) * 1000 <= clock.now()) return null;
      const parts = rawPath.split('/').slice(1).map(decodeSegment);
      if (parts.length === 0 || parts.some((part) => part === null || part === '')) return null;
      const expected = mac(parts, expires);
      if (!crypto.timingSafeEqual(expected, Buffer.from(sig, 'hex'))) return null;
      // The signature is a credential: log what was opened, never the link itself.
      logger.info('signed link opened', { route: parts[0], gallery: parts[1] });
      return { parts, expires: Number(expires) };
    },
  };
}

module.exports = { createLinks, MIN_SECRET_BYTES };
