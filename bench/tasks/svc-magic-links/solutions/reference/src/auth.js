'use strict';
const crypto = require('node:crypto');

const MAX_EMAIL_LENGTH = 254;
const MAX_NEXT_LENGTH = 2048;
const DEFAULT_REDIRECT = '/';
const SITE = 'http://site.invalid';

// A practical address shape: no whitespace, control characters or characters that carry meaning in mail headers, one
// "@", and a domain of dot-separated labels. Each class excludes the separator after it, so matching stays linear.
const ATOM = '[^\\u0000-\\u0020\\u007f@",;:<>()\\[\\]\\\\.]+';
const EMAIL = new RegExp(`^${ATOM}(?:\\.${ATOM})*@${ATOM}(?:\\.${ATOM})+$`);

// The canonical form of an address, or null when the value is not an address. Case and surrounding whitespace do not
// distinguish addresses: "Anna@Example.pl " and "anna@example.pl" are one account.
function normalizeEmail(value) {
  if (typeof value !== 'string' || value.length > MAX_EMAIL_LENGTH + 64) return null;
  const email = value.trim().toLowerCase();
  if (email.length === 0 || email.length > MAX_EMAIL_LENGTH || !EMAIL.test(email)) return null;
  return email;
}

// The page to open after sign-in: "next" when it is a path on this site, otherwise "/". The value is resolved with the
// WHATWG URL parser (the one browsers use), and anything browsers would strip or reinterpret (control characters,
// spaces, backslashes) is refused, so "//host", "/\host" or "\t//host" cannot point elsewhere.
function safeRedirect(next) {
  if (typeof next !== 'string' || next.length > MAX_NEXT_LENGTH || !next.startsWith('/')) return DEFAULT_REDIRECT;
  if (/[\u0000- \u007f\\]/.test(next) || next.startsWith('//')) return DEFAULT_REDIRECT;
  try {
    return new URL(next, SITE).origin === SITE ? next : DEFAULT_REDIRECT;
  } catch {
    return DEFAULT_REDIRECT;
  }
}

// 256 bits from the CSPRNG, URL-safe. Only the SHA-256 of a token is kept, so a memory dump holds no usable secret.
const newToken = () => crypto.randomBytes(32).toString('base64url');
const digest = (token) => crypto.createHash('sha256').update(token).digest('base64url');
const TOKEN_SHAPE = /^[A-Za-z0-9_-]{20,128}$/;

// Fixed-window counters per key. take() counts an attempt and says whether it is within the limit. Expired windows are
// swept when the table fills up, and the oldest key is dropped if it is still full, so memory stays bounded.
function createLimiter({ limit, windowMs, maxKeys = 50000 }) {
  const windows = new Map();
  return {
    take(key, now) {
      let entry = windows.get(key);
      if (!entry || entry.resetAt <= now) {
        if (!entry && windows.size >= maxKeys) {
          for (const [k, e] of windows) if (e.resetAt <= now) windows.delete(k);
          if (windows.size >= maxKeys) windows.delete(windows.keys().next().value);
        }
        entry = { count: 0, resetAt: now + windowMs };
        windows.set(key, entry);
      }
      entry.count += 1;
      return entry.count <= limit;
    },
  };
}

// Single-use, expiring tokens kept by digest. Each record names its purpose ("signin" or "email"), so a token issued for
// one purpose can never be redeemed for another, and its account, so all tokens of an account can be revoked at once.
function createTokenTable({ maxEntries = 100000 } = {}) {
  const records = new Map(); // digest -> record
  const byAccount = new Map(); // accountId -> Set<digest>

  const remove = (key) => {
    const record = records.get(key);
    if (!record) return;
    records.delete(key);
    const keys = byAccount.get(record.accountId);
    if (keys) {
      keys.delete(key);
      if (keys.size === 0) byAccount.delete(record.accountId);
    }
  };
  const sweep = (now) => {
    for (const [key, record] of records) if (record.expiresAt <= now) remove(key);
  };

  return {
    // Issues a token for { purpose, accountId, ...data } that lives for ttlMs; returns the token.
    issue(record, ttlMs, now) {
      if (records.size >= maxEntries) sweep(now);
      if (records.size >= maxEntries) remove(records.keys().next().value);
      const token = newToken();
      const key = digest(token);
      records.set(key, { ...record, expiresAt: now + ttlMs });
      if (!byAccount.has(record.accountId)) byAccount.set(record.accountId, new Set());
      byAccount.get(record.accountId).add(key);
      return token;
    },
    // The record of a live token of this purpose, removed so that it cannot be used again; null otherwise.
    redeem(token, purpose, now) {
      if (typeof token !== 'string' || !TOKEN_SHAPE.test(token)) return null;
      const key = digest(token);
      const record = records.get(key);
      if (!record || record.purpose !== purpose) return null;
      remove(key);
      return record.expiresAt > now ? record : null;
    },
    // The record of a live token of this purpose without using it up; null otherwise.
    peek(token, purpose, now) {
      if (typeof token !== 'string' || !TOKEN_SHAPE.test(token)) return null;
      const record = records.get(digest(token));
      return record && record.purpose === purpose && record.expiresAt > now ? record : null;
    },
    // Ends every token of an account, or only those of one purpose.
    revokeAccount(accountId, purpose) {
      for (const key of [...(byAccount.get(accountId) ?? [])]) {
        if (!purpose || records.get(key).purpose === purpose) remove(key);
      }
    },
    revoke(token) {
      if (typeof token === 'string') remove(digest(token));
    },
  };
}

module.exports = { normalizeEmail, safeRedirect, createLimiter, createTokenTable, MAX_EMAIL_LENGTH, DEFAULT_REDIRECT };
