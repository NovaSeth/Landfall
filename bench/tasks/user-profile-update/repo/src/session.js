'use strict';

// The caller of a request, from "Authorization: Bearer <token>"; null when the header is missing or the token is unknown.
function authenticate(req, store) {
  const match = /^Bearer ([A-Za-z0-9._~+/-]+=*)$/.exec(req.headers.authorization ?? '');
  return match ? store.userForToken(match[1]) : null;
}

module.exports = { authenticate };
