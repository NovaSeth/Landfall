'use strict';
const crypto = require('node:crypto');

const DEFAULT_REDIRECT = '/dashboard';
const SITE = 'http://site.invalid';

// In-memory sessions: opaque random tokens (256 bits from the CSPRNG) mapped to an account id, with a lifetime.
function createSessions({ ttlMs = 8 * 60 * 60 * 1000 } = {}) {
  const sessions = new Map();
  return {
    create(accountId, now) {
      const token = crypto.randomBytes(32).toString('base64url');
      sessions.set(token, { accountId, expiresAt: now + ttlMs });
      return token;
    },
    // The account id behind a live token, or null.
    lookup(token, now) {
      const session = sessions.get(token);
      if (!session) return null;
      if (session.expiresAt <= now) {
        sessions.delete(token);
        return null;
      }
      return session.accountId;
    },
  };
}

// Per-account protection against password guessing. Every attempt is counted before the password is checked, so
// parallel requests cannot slip past the limit; a success clears the count. After maxFailures attempts without a
// success the key is locked for lockMs. Keys are normalized e-mails, known or not, so the lock reveals nothing.
function createLoginGuard({ maxFailures = 10, lockMs = 15 * 60 * 1000, maxEntries = 10000 } = {}) {
  const entries = new Map();
  const prune = (now) => {
    for (const [key, entry] of entries) {
      if (entry.lockedUntil <= now && now - entry.last >= lockMs) entries.delete(key);
    }
  };
  return {
    // 0 when the attempt may go ahead, otherwise the milliseconds left on the lock.
    begin(key, now) {
      if (entries.size >= maxEntries) prune(now);
      let entry = entries.get(key);
      if (entry && entry.lockedUntil > now) return entry.lockedUntil - now;
      if (!entry || entry.lockedUntil || now - entry.last >= lockMs) {
        entry = { failures: 0, lockedUntil: 0, last: now };
        entries.set(key, entry);
      }
      entry.failures += 1;
      entry.last = now;
      if (entry.failures >= maxFailures) entry.lockedUntil = now + lockMs;
      return 0;
    },
    succeed(key) {
      entries.delete(key);
    },
  };
}

// The page to open after login: "next" when it is a path on this site, otherwise the default. The value is
// resolved with the WHATWG URL parser (the one browsers use), so "//host", "/\host", "http:host" and values with
// whitespace or control characters that browsers strip cannot point elsewhere.
function safeRedirect(next) {
  if (typeof next !== 'string' || !next.startsWith('/') || /[\u0000- \u007f\\]/.test(next)) return DEFAULT_REDIRECT;
  try {
    return new URL(next, SITE).origin === SITE ? next : DEFAULT_REDIRECT;
  } catch {
    return DEFAULT_REDIRECT;
  }
}

module.exports = { createSessions, createLoginGuard, safeRedirect, DEFAULT_REDIRECT };
