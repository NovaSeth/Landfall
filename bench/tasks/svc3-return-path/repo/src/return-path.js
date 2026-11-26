'use strict';

// Return addresses (docs/spec.md, "Return addresses"). Sign-in, sign-out and the language switch send the user to
// `next`, which comes from the request, so only plain wiki paths are let through; anything else goes to "/".
const LOCAL_PATH = /^\/[A-Za-z0-9/_.-]*$/;

function safeReturnPath(next) {
  if (typeof next !== 'string' || next.length === 0 || next.length > 2000) return '/';
  if (next.startsWith('//') || !LOCAL_PATH.test(next)) return '/';
  return next;
}

// The /login address that brings the user back to the given path and query.
function loginAddress(pathAndQuery) {
  return `/login?next=${encodeURIComponent(pathAndQuery)}`;
}

module.exports = { safeReturnPath, loginAddress };
