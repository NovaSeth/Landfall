'use strict';

// Configuration from environment variables. Missing values fall back to defaults suitable for local development.
function loadConfig(env = process.env) {
  return {
    port: Number(env.PORT || 8080),
    ssoSecret: env.SSO_SECRET || '',
  };
}

module.exports = { loadConfig };
