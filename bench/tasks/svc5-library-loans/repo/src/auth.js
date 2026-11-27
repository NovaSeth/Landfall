'use strict';
const crypto = require('node:crypto');

// Access tokens of the library apps. The member app gets a token for a member, the desk terminals one for a staff
// account. Only a SHA-256 digest of each token is kept.
function createAuth() {
  const accounts = new Map(); // digest -> { id, role }
  const digest = (token) => crypto.createHash('sha256').update(token).digest('hex');

  return {
    // Issues a token for an account. role is 'member' or 'staff'.
    issue(id, role = 'member') {
      if (role !== 'member' && role !== 'staff') throw new TypeError(`unknown role ${role}`);
      const token = `lib_${crypto.randomBytes(24).toString('base64url')}`;
      accounts.set(digest(token), { id: String(id), role });
      return token;
    },

    // { id, role } for a valid token, null otherwise.
    identify(token) {
      if (typeof token !== 'string' || token.length === 0 || token.length > 200) return null;
      const account = accounts.get(digest(token));
      return account ? { ...account } : null;
    },
  };
}

module.exports = { createAuth };
