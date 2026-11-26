'use strict';
// Portal accounts: { id, name, role: 'patient' | 'clinician' }, each with an access token. In production the
// identity provider issues the tokens; here they come from a list.
const crypto = require('node:crypto');

function createPeople(entries = []) {
  const byId = new Map();
  const byToken = new Map();
  const digest = (token) => crypto.createHash('sha256').update(token).digest('hex');
  for (const { token, ...person } of entries) {
    byId.set(person.id, Object.freeze({ id: person.id, name: person.name, role: person.role }));
    if (token) byToken.set(digest(token), person.id);
  }
  return {
    forToken(token) {
      if (typeof token !== 'string' || !token || token.length > 200) return null;
      const id = byToken.get(digest(token));
      return id ? byId.get(id) : null;
    },
    get: (id) => byId.get(id) ?? null,
  };
}

// The access log: append-only, kept by the hospital's audit service. Entries are listed oldest first.
function createAccessLog() {
  const entries = [];
  return {
    async record(entry) {
      await new Promise((resolve) => setImmediate(resolve));
      entries.push(Object.freeze({ ...entry }));
    },
    async entries() { return entries.map((e) => ({ ...e })); },
  };
}

module.exports = { createPeople, createAccessLog };
