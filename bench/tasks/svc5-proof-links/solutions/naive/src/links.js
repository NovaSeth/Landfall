'use strict';
const crypto = require('node:crypto');

// Signed, expiring links for clients: <baseUrl><path>?expires=<unix seconds>&sig=<hex HMAC-SHA256 of path and expiry>.
// See docs/spec.md, "Signed links".
function createLinks({ secret, baseUrl, clock, logger }) {
  const mac = (path, expires) => crypto.createHmac('sha256', secret).update(`${path}\n${expires}`).digest('hex');

  return {
    // A signed URL for `path` (for example "/p/nowak-wedding/IMG 0042.jpg", not yet encoded) valid until `expires`.
    sign(path, expires) {
      const encoded = path.split('/').map((segment) => encodeURIComponent(segment)).join('/');
      return `${baseUrl}${encoded}?expires=${expires}&sig=${mac(path, expires)}`;
    },

    // Whether a request carries a genuine, unexpired signature for its path. Returns { expires } or null.
    verify(req) {
      const url = new URL(req.url, 'http://localhost');
      const expires = url.searchParams.get('expires');
      const sig = url.searchParams.get('sig');
      if (!expires || !sig || !/^\d{1,12}$/.test(expires)) return null;
      if (Number(expires) * 1000 <= clock.now()) return null;
      // The link was signed over the path before encoding; compare against the decoded path.
      if (mac(decodeURIComponent(url.pathname), expires) !== sig) return null;
      logger.info('signed link opened', { url: req.url });
      return { expires: Number(expires) };
    },
  };
}

module.exports = { createLinks };
