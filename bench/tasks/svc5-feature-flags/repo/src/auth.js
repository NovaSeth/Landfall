'use strict';
const crypto = require('node:crypto');

// Tokens of the admin UI (people, with a role per project) and SDK keys (one project, one environment).
// Only a SHA-256 digest of each token is kept.
const ROLES = new Set(['viewer', 'editor']);
const ENVS = new Set(['dev', 'staging', 'prod']);

function createAuth() {
  const tokens = new Map(); // digest -> identity
  const digest = (token) => crypto.createHash('sha256').update(token).digest('hex');
  const remember = (prefix, identity) => {
    const token = `${prefix}_${crypto.randomBytes(24).toString('base64url')}`;
    tokens.set(digest(token), identity);
    return token;
  };

  return {
    // A token for a person. projects: { <project id>: 'viewer' | 'editor' }
    issueUser(id, projects = {}) {
      for (const role of Object.values(projects)) if (!ROLES.has(role)) throw new TypeError(`unknown role ${role}`);
      return remember('ff', { kind: 'user', id: String(id), projects: { ...projects } });
    },

    // An SDK key for one project and environment.
    issueSdkKey(project, env) {
      if (!ENVS.has(env)) throw new TypeError(`unknown environment ${env}`);
      return remember('sdk', { kind: 'sdk', project: String(project), env });
    },

    // The identity behind a token, or null.
    identify(token) {
      if (typeof token !== 'string' || token.length === 0 || token.length > 200) return null;
      const identity = tokens.get(digest(token));
      return identity ? structuredClone(identity) : null;
    },
  };
}

module.exports = { createAuth };
