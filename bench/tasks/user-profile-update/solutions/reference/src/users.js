'use strict';

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;
const LOCALE = /^[A-Za-z]{2,3}(?:-[A-Za-z0-9]{2,8})*$/;
const MAX_DISPLAY_NAME = 100;

// The fields a user may change on their own profile. Everything else (role, tenantId, id, passwordHash,
// emailVerified) is owned by the server and never taken from a request.
const EDITABLE = ['displayName', 'email', 'locale'];

// The e-mail address rule of the product: one "@", no spaces, a dot in the domain, at most 254 characters.
function isEmail(value) {
  return typeof value === 'string' && value.length <= 254 && EMAIL.test(value);
}

// What the API may show of a user. Credentials never leave the server.
function publicView(user) {
  const { id, tenantId, role, email, displayName, locale, emailVerified } = user;
  return { id, tenantId, role, email, displayName, locale, emailVerified };
}

// Turns a parsed PATCH body into the changes to store, or { error } describing why the body is refused.
function profileChanges(body) {
  if (body === null || typeof body !== 'object' || Array.isArray(body)) return { error: 'the body must be a JSON object' };
  const unknown = Object.keys(body).filter((field) => !EDITABLE.includes(field));
  if (unknown.length) return { error: `fields that cannot be changed: ${unknown.join(', ')}` };
  const changes = {};
  if ('displayName' in body) {
    const name = typeof body.displayName === 'string' ? body.displayName.trim() : '';
    if (!name || name.length > MAX_DISPLAY_NAME) return { error: `displayName must be 1 to ${MAX_DISPLAY_NAME} characters` };
    changes.displayName = name;
  }
  if ('email' in body) {
    if (!isEmail(body.email)) return { error: 'email is not a valid e-mail address' };
    changes.email = body.email;
  }
  if ('locale' in body) {
    if (typeof body.locale !== 'string' || !LOCALE.test(body.locale)) return { error: 'locale must be a language tag such as pl-PL' };
    changes.locale = body.locale;
  }
  return { changes };
}

module.exports = { isEmail, publicView, profileChanges };
