'use strict';

// The client address of a request (docs/spec.md, "Deployment"): the address throttles, sessions and the audit log
// go by. Behind the balancers it is the first entry of X-Forwarded-For.
function clientAddress(req, config = {}) {
  const forwarded = req.headers['x-forwarded-for'];
  if (typeof forwarded === 'string' && forwarded.trim() !== '') {
    const first = forwarded.split(',')[0].trim();
    return first.startsWith('::ffff:') && first.includes('.') ? first.slice(7) : first;
  }
  const address = req.socket.remoteAddress ?? '';
  return address.startsWith('::ffff:') && address.includes('.') ? address.slice(7) : address;
}

module.exports = { clientAddress };
