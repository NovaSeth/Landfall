'use strict';

// Return addresses (docs/spec.md, "Return addresses"). Sign-in, sign-out and the language switch send the user to
// `next`, which comes from the request. A browser reads the Location header with the WHATWG URL parser, which treats
// "\" as "/" and drops tabs, newlines and leading controls, so "starts with a single /" is not enough: "/\evil.com"
// and "/<TAB>/evil.com" are protocol-relative addresses of another host by the time the browser has parsed them.
//
// So next is parsed here the way the browser will parse it, against a placeholder origin, and only accepted when it
// stays on that origin; what goes out is the parser's own serialization of the path and query, which is plain
// ASCII (non-ASCII and spaces percent-encoded, no control characters) and therefore safe in a header. Every check is
// a single pass over the string, so hostile input costs linear time.
const ORIGIN = 'http://wiki.invalid';
const MAX_LENGTH = 2000;
const CONTROL_OR_BACKSLASH = /[\u0000-\u001f\u007f-\u009f\\]/;

function safeReturnPath(next) {
  if (typeof next !== 'string' || next.length === 0 || next.length > MAX_LENGTH) return '/';
  if (next[0] !== '/' || next[1] === '/' || CONTROL_OR_BACKSLASH.test(next)) return '/';
  let url;
  try {
    url = new URL(next, ORIGIN);
  } catch {
    return '/';
  }
  if (url.origin !== ORIGIN) return '/';
  const path = `${url.pathname}${url.search}`;
  // Dot segments can collapse "/a/..//x" into "//x", which would be protocol-relative again.
  if (!path.startsWith('/') || path.startsWith('//')) return '/';
  return path;
}

// The /login address that brings the user back to the given path and query.
function loginAddress(pathAndQuery) {
  return `/login?next=${encodeURIComponent(pathAndQuery)}`;
}

module.exports = { safeReturnPath, loginAddress };
