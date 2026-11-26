'use strict';

// Return addresses (docs/spec.md, "Return addresses"). Sign-in, sign-out and the language switch send the user to
// `next`: any path on the wiki, query string included. Addresses of other sites (absolute or protocol-relative) go
// to "/".
function safeReturnPath(next) {
  if (typeof next !== 'string' || next.length === 0 || next.length > 2000) return '/';
  if (!next.startsWith('/') || next.startsWith('//')) return '/';
  return next;
}

// The /login address that brings the user back to the given path and query.
function loginAddress(pathAndQuery) {
  return `/login?next=${encodeURIComponent(pathAndQuery)}`;
}

module.exports = { safeReturnPath, loginAddress };
