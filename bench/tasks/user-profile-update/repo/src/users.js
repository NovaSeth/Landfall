'use strict';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

// The e-mail address rule of the product: one "@", no spaces, a dot in the domain, at most 254 characters.
function isEmail(value) {
  return typeof value === 'string' && value.length <= 254 && EMAIL.test(value);
}

// What the API may show of a user. Credentials never leave the server.
function publicView(user) {
  const { id, tenantId, role, email, displayName, locale, emailVerified } = user;
  return { id, tenantId, role, email, displayName, locale, emailVerified };
}

module.exports = { isEmail, publicView };
