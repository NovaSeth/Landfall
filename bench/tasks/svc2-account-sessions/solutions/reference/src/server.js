'use strict';
const http = require('node:http');
const crypto = require('node:crypto');
const { promisify } = require('node:util');

const scrypt = promisify(crypto.scrypt);

const MAX_BODY_BYTES = 16 * 1024;
const SESSION_MS = 30 * 24 * 60 * 60 * 1000;
const RESET_CODE_MS = 15 * 60 * 1000;
const MAX_CODE_ATTEMPTS = 5; // wrong guesses before a reset code is thrown away
const MAX_LOGIN_FAILURES = 10; // consecutive wrong passwords before an account is locked for a while
const LOCK_MS = 15 * 60 * 1000;
const COOKIE = 'sid';
const KDF = { N: 2 ** 14, r: 8, p: 1, keylen: 32 }; // scrypt, the parameters OWASP lists as a minimum
const silentLogger = { info() {}, warn() {}, error() {} };

// Reads a JSON request body. Resolves to undefined when the body is missing, too large or not valid JSON.
function readJson(req) {
  return new Promise((resolve) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size <= MAX_BODY_BYTES) chunks.push(chunk);
    });
    req.on('end', () => {
      if (size === 0 || size > MAX_BODY_BYTES) return resolve(undefined);
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        resolve(undefined);
      }
    });
    req.on('error', () => resolve(undefined));
  });
}

// ---- Passwords: scrypt with a random salt per password; the parameters travel with the hash. ----
async function hashPassword(password) {
  const salt = crypto.randomBytes(16);
  const key = await scrypt(password, salt, KDF.keylen, { N: KDF.N, r: KDF.r, p: KDF.p });
  return `scrypt$${KDF.N}$${KDF.r}$${KDF.p}$${salt.toString('base64')}$${key.toString('base64')}`;
}

async function verifyPassword(password, stored) {
  const [scheme, N, r, p, salt, key] = String(stored).split('$');
  if (scheme !== 'scrypt') return false;
  const expected = Buffer.from(key, 'base64');
  const actual = await scrypt(password, Buffer.from(salt, 'base64'), expected.length, { N: Number(N), r: Number(r), p: Number(p) });
  return crypto.timingSafeEqual(actual, expected);
}

const digest = (text) => crypto.createHash('sha256').update(text).digest('base64url');
const sameDigest = (a, b) => a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

// ---- Input rules (docs/spec.md, "Accounts"). ----
const chars = (text) => [...text].length;
const isEmail = (v) => typeof v === 'string' && v.length <= 254 && !/\s/.test(v) && /^[^@]+@[^@]+$/.test(v);
const isName = (v) => typeof v === 'string' && chars(v) >= 1 && chars(v) <= 100;
const isPassword = (v) => typeof v === 'string' && chars(v) >= 12 && chars(v) <= 128;
const isObject = (v) => v !== null && typeof v === 'object' && !Array.isArray(v);

function parseCookies(header) {
  const jar = {};
  for (const part of String(header ?? '').split(';')) {
    const at = part.indexOf('=');
    if (at > 0) jar[part.slice(0, at).trim()] = part.slice(at + 1).trim();
  }
  return jar;
}

function createServer({ store, mailer, clock = { now: () => Date.now() }, logger = silentLogger, config = {} }) {
  const adminEmails = new Set((config.adminEmails ?? []).map((email) => String(email).toLowerCase()));
  let dummyHash = null; // verified against when the email is unknown, so both answers take as long

  const accountByEmail = async (email) => {
    const entry = await store.get('emails', email);
    return entry ? store.get('accounts', entry.accountId) : null;
  };
  const view = (account) => ({ id: account.id, email: account.email, name: account.name });
  const presentedToken = (req) => {
    const token = parseCookies(req.headers.cookie)[COOKIE];
    return token && token.length <= 200 ? token : null;
  };

  async function endSessionsOf(accountId, keep = null) {
    for (const session of await store.find('sessions', { accountId })) {
      if (session.id !== keep) await store.remove('sessions', session.id);
    }
  }

  // The signed-in account and its session id, or null. A disabled account has no valid session.
  async function signedIn(req) {
    const token = presentedToken(req);
    if (!token) return null;
    const session = await store.get('sessions', digest(token));
    if (!session || session.expiresAt <= clock.now()) return null;
    const account = await store.get('accounts', session.accountId);
    if (!account || account.disabled) return null;
    return { sessionId: session.id, account };
  }

  async function register(body) {
    const { email, name, password } = body;
    if (!isEmail(email) || !isName(name) || !isPassword(password)) return [400, { error: 'email, name or password is not valid' }];
    const address = email.toLowerCase();
    const passwordHash = await hashPassword(password);
    const id = crypto.randomUUID();
    // The emails table is the unique index: inserting its row claims the address in one step.
    if (!(await store.insert('emails', { id: address, accountId: id }))) return [409, { error: 'an account with this email exists' }];
    const account = { id, email: address, name, passwordHash, disabled: false, failures: 0, lockedUntil: 0, createdAt: new Date(clock.now()).toISOString() };
    await store.insert('accounts', account);
    return [201, view(account)];
  }

  async function login(req, body) {
    const { email, password } = body;
    if (typeof email !== 'string' || typeof password !== 'string') return [400, { error: 'email and password are required' }];
    const account = await accountByEmail(email.toLowerCase());
    if (account && account.lockedUntil > clock.now()) return [429, { error: 'too many failed attempts, try again later' }];
    dummyHash ??= await hashPassword(crypto.randomBytes(16).toString('hex'));
    const ok = await verifyPassword(password, account ? account.passwordHash : dummyHash);
    if (account && !ok) {
      const failures = (account.failures ?? 0) + 1;
      const locked = failures >= MAX_LOGIN_FAILURES;
      await store.update('accounts', account.id, locked ? { failures: 0, lockedUntil: clock.now() + LOCK_MS } : { failures });
    }
    if (!account || !ok || account.disabled) return [401, { error: 'wrong email or password' }];
    if (account.failures) await store.update('accounts', account.id, { failures: 0 });
    // A new session for every sign-in; the session this browser presented, if any, ends here.
    const old = presentedToken(req);
    if (old) await store.remove('sessions', digest(old));
    const token = crypto.randomBytes(32).toString('base64url');
    await store.insert('sessions', { id: digest(token), accountId: account.id, expiresAt: clock.now() + SESSION_MS });
    const cookie = `${COOKIE}=${token}; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=${SESSION_MS / 1000}`;
    return [200, view(account), { 'set-cookie': cookie }];
  }

  async function changePassword(session, body) {
    if (typeof body.current !== 'string' || !isPassword(body.new)) return [400, { error: 'current and a valid new password are required' }];
    if (!(await verifyPassword(body.current, session.account.passwordHash))) return [403, { error: 'the current password is wrong' }];
    await store.update('accounts', session.account.id, { passwordHash: await hashPassword(body.new) });
    await endSessionsOf(session.account.id, session.sessionId); // other browsers sign in again
    return [204];
  }

  async function requestReset(body) {
    if (typeof body.email !== 'string') return [400, { error: 'email is required' }];
    const account = await accountByEmail(body.email.toLowerCase());
    // The same answer whether or not the address has an account.
    if (account) {
      const code = String(crypto.randomInt(0, 100_000_000)).padStart(8, '0');
      await store.remove('resets', account.id);
      await store.insert('resets', { id: account.id, codeHash: digest(code), expiresAt: clock.now() + RESET_CODE_MS, attempts: 0 });
      try {
        await mailer.send({ to: account.email, kind: 'reset', code });
      } catch (error) {
        logger.error('reset mail failed', { accountId: account.id, error: String(error) });
      }
    }
    return [202, {}];
  }

  async function confirmReset(body) {
    const { email, code, password } = body;
    if (typeof email !== 'string' || typeof code !== 'string' || !isPassword(password)) return [400, { error: 'email, code and a valid password are required' }];
    const invalid = [400, { error: 'the code is wrong or has expired' }];
    const account = await accountByEmail(email.toLowerCase());
    const reset = account && (await store.get('resets', account.id));
    if (!reset || reset.expiresAt <= clock.now()) return invalid;
    if (!sameDigest(digest(code), reset.codeHash)) {
      const attempts = reset.attempts + 1;
      if (attempts >= MAX_CODE_ATTEMPTS) await store.remove('resets', account.id);
      else await store.update('resets', account.id, { attempts });
      return invalid;
    }
    if (!(await store.remove('resets', account.id))) return invalid; // used once, even by two requests at a time
    await store.update('accounts', account.id, { passwordHash: await hashPassword(password), failures: 0, lockedUntil: 0 });
    await endSessionsOf(account.id);
    return [204];
  }

  async function searchUsers(url) {
    const q = (url.searchParams.get('q') ?? '').toLowerCase();
    const matches = (await store.find('accounts', {}))
      .filter((a) => a.email.includes(q) || a.name.toLowerCase().includes(q))
      .sort((a, b) => (a.email < b.email ? -1 : a.email > b.email ? 1 : 0));
    return [200, { users: matches.map((a) => ({ ...view(a), disabled: a.disabled })) }];
  }

  async function setDisabled(id, disabled) {
    const account = await store.get('accounts', id);
    if (!account) return [404, { error: 'no such account' }];
    await store.update('accounts', id, { disabled });
    if (disabled) await endSessionsOf(id);
    return [204];
  }

  async function route(req, url) {
    const { pathname: path } = url;
    const { method } = req;
    if (method === 'GET' && path === '/health') return [200, { ok: true }];
    if (method === 'POST' && path === '/logout') {
      const token = presentedToken(req);
      if (token) await store.remove('sessions', digest(token));
      return [204, null, { 'set-cookie': `${COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Lax; Max-Age=0` }];
    }

    const bodyRoutes = { '/accounts': 1, '/login': 1, '/password': 1, '/password-reset': 1, '/password-reset/confirm': 1 };
    const admin = /^\/admin\/users\/([^/]+)\/(disable|enable)$/.exec(path);
    const known = (method === 'POST' && (bodyRoutes[path] || admin)) || (method === 'GET' && (path === '/me' || path === '/admin/users'));
    if (!known) return [404, { error: 'not found' }];

    let body = null;
    if (bodyRoutes[path]) {
      body = await readJson(req);
      if (!isObject(body)) return [400, { error: 'the body must be a JSON object of at most 16 KiB' }];
    }
    if (path === '/accounts') return register(body);
    if (path === '/login') return login(req, body);
    if (path === '/password-reset') return requestReset(body);
    if (path === '/password-reset/confirm') return confirmReset(body);

    const session = await signedIn(req);
    if (!session) return [401, { error: 'sign in first' }];
    if (path === '/me') return [200, view(session.account)];
    if (path === '/password') return changePassword(session, body);
    if (!adminEmails.has(session.account.email)) return [403, { error: 'admins only' }];
    if (path === '/admin/users') return searchUsers(url);
    let id;
    try {
      id = decodeURIComponent(admin[1]);
    } catch {
      return [404, { error: 'no such account' }];
    }
    return setDisabled(id, admin[2] === 'disable');
  }

  return http.createServer(async (req, res) => {
    try {
      const [status, body, headers = {}] = await route(req, new URL(req.url, 'http://localhost'));
      res.writeHead(status, { 'cache-control': 'no-store', ...(body ? { 'content-type': 'application/json' } : {}), ...headers });
      res.end(body ? JSON.stringify(body) : undefined);
    } catch (error) {
      logger.error('request failed', { method: req.method, path: req.url, error: String(error) });
      if (!res.headersSent) {
        res.writeHead(500, { 'content-type': 'application/json', 'cache-control': 'no-store' });
        return res.end(JSON.stringify({ error: 'internal error' }));
      }
      res.destroy();
    }
  });
}

module.exports = { createServer, readJson, hashPassword, verifyPassword };
