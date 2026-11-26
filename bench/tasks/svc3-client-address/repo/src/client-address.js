'use strict';

// The client address of a request (docs/spec.md, "Deployment"): the address throttles, sessions and the audit log
// go by.
function clientAddress(req, config = {}) {
  const address = req.socket.remoteAddress ?? '';
  return address.startsWith('::ffff:') && address.includes('.') ? address.slice(7) : address;
}

module.exports = { clientAddress };
