'use strict';

// User accounts, owned by the sign-up service (read-only here). A user is { id, email, name }. E-mail addresses are
// kept in lower case and compared case-insensitively.
function createUsers(list = []) {
  const byId = new Map();
  const byMail = new Map();
  const users = {
    add({ id, email, name }) {
      const user = { id, email: String(email).toLowerCase(), name };
      byId.set(id, user);
      byMail.set(user.email, user);
      return users;
    },
    get(id) {
      const u = byId.get(id);
      return u ? { ...u } : null;
    },
    // The user with this e-mail address (any case), or null.
    byEmail(email) {
      if (typeof email !== 'string') return null;
      const u = byMail.get(email.toLowerCase());
      return u ? { ...u } : null;
    },
  };
  list.forEach((u) => users.add(u));
  return users;
}

module.exports = { createUsers };
