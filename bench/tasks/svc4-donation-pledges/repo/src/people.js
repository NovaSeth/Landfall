'use strict';
// Accounts. In production they come from the identity provider; here they are built from a list.
// A person is { id, name, email, role: 'donor' | 'fundraiser' } and signs in with an access token.
const crypto = require('node:crypto');

function createPeople(entries = []) {
  const byId = new Map();
  const byToken = new Map();
  const digest = (token) => crypto.createHash('sha256').update(token).digest('hex');
  for (const { token, ...person } of entries) {
    byId.set(person.id, Object.freeze({ id: person.id, name: person.name, email: person.email, role: person.role }));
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

// Campaigns are edited in the CMS; the service reads them. { id, title, currency, goal_minor, status: 'open'|'closed' }
function createCampaigns(entries = []) {
  const byId = new Map(entries.map((c) => [c.id, Object.freeze({ status: 'open', ...c })]));
  return { get: (id) => byId.get(id) ?? null };
}

module.exports = { createPeople, createCampaigns };
