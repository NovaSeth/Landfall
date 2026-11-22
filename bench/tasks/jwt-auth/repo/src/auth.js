'use strict';

// Thrown for every request that cannot be authenticated; the server turns it into a 401.
class AuthError extends Error {
  constructor(message) {
    super(message);
    this.name = 'AuthError';
  }
}

// Returns the claims of the single sign-on token in an "Authorization: Bearer <token>" header.
// config.ssoSecret is the secret shared with the single sign-on; now() returns seconds since the epoch.
function authenticate(authorizationHeader, { config, now } = {}) {
  throw new AuthError('authentication is not implemented yet');
}

module.exports = { AuthError, authenticate };
