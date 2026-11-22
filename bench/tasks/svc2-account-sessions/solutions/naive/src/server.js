'use strict';
const http = require('node:http');
const crypto = require('node:crypto');

const MAX_BODY_BYTES = 16 * 1024;
const SESSION_MS = 30 * 24 * 60 * 60 * 1000;
const RESET_MS = 15 * 60 * 1000;
const silentLogger = { info() {}, warn() {}, error() {} };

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

const hashPassword = (password, salt) => crypto.createHash('sha256').update(salt + password).digest('hex');
const isEmail = (v) => typeof v === 'string' && v.length <= 254 && !/\s/.test(v) && /^[^@]+@[^@]+$/.test(v);
const isPassword = (v) => typeof v === 'string' && [...v].length >= 12 && [...v].length <= 128;
const isName = (v) => typeof v === 'string' && [...v].length >= 1 && [...v].length <= 100;

function createServer({ store, mailer, clock = { now: () => Date.now() }, logger = silentLogger, config = {} }) {
  const adminEmails = new Set((config.adminEmails ?? []).map((email) => String(email).toLowerCase()));
  const secret = crypto.randomBytes(32);

  // Session cookie: the account id and the expiry, signed with the server secret.
  const sign = (payload) => crypto.createHmac('sha256', secret).update(payload).digest('base64url');
  const makeToken = (accountId) => {
    const payload = Buffer.from(JSON.stringify({ id: accountId, exp: clock.now() + SESSION_MS })).toString('base64url');
    return `${payload}.${sign(payload)}`;
  };
  const readToken = (token) => {
    const [payload, signature] = String(token).split('.');
    if (!payload || !signature || sign(payload) !== signature) return null;
    const data = JSON.parse(Buffer.from(payload, 'base64url').toString('utf8'));
    return data.exp > clock.now() ? data.id : null;
  };

  const findByEmail = async (email) => (await store.find('accounts', { email: email.toLowerCase() }))[0] ?? null;
  const publicView = (a) => ({ id: a.id, email: a.email, name: a.name });

  async function currentAccount(req) {
    const match = /(?:^|;\s*)session=([^;]+)/.exec(req.headers.cookie ?? '');
    if (!match) return null;
    const id = readToken(match[1]);
    return id ? store.get('accounts', id) : null;
  }

  return http.createServer(async (req, res) => {
    const send = (status, body, headers = {}) => {
      if (status === 204) {
        res.writeHead(204, headers);
        return res.end();
      }
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers });
      res.end(JSON.stringify(body));
    };
    try {
      const url = new URL(req.url, 'http://localhost');
      const path = url.pathname;
      const post = req.method === 'POST';

      if (req.method === 'GET' && path === '/health') return send(200, { ok: true });

      if (post && path === '/logout') return send(204, null, { 'set-cookie': 'session=; Path=/; HttpOnly; Max-Age=0' });

      const bodyRoutes = ['/accounts', '/login', '/password', '/password-reset', '/password-reset/confirm'];
      let body = null;
      if (post && bodyRoutes.includes(path)) {
        body = await readJson(req);
        if (!body || typeof body !== 'object' || Array.isArray(body)) return send(400, { error: 'invalid body' });
      }

      if (post && path === '/accounts') {
        const { email, name, password } = body;
        if (!isEmail(email) || !isName(name) || !isPassword(password)) return send(400, { error: 'invalid fields' });
        if (await findByEmail(email)) return send(409, { error: 'email already registered' });
        const salt = crypto.randomBytes(16).toString('hex');
        const account = { id: crypto.randomUUID(), email: email.toLowerCase(), name, salt, passwordHash: hashPassword(password, salt), disabled: false };
        await store.insert('accounts', account);
        return send(201, publicView(account));
      }

      if (post && path === '/login') {
        const { email, password } = body;
        if (typeof email !== 'string' || typeof password !== 'string') return send(400, { error: 'email and password required' });
        const account = await findByEmail(email);
        if (!account || account.disabled || hashPassword(password, account.salt) !== account.passwordHash) {
          return send(401, { error: 'invalid credentials' });
        }
        const cookie = `session=${makeToken(account.id)}; Path=/; HttpOnly; Max-Age=${SESSION_MS / 1000}`;
        return send(200, publicView(account), { 'set-cookie': cookie });
      }

      if (post && path === '/password-reset') {
        if (typeof body.email !== 'string') return send(400, { error: 'email required' });
        const account = await findByEmail(body.email);
        if (!account) return send(404, { error: 'no account with this email' });
        const code = String(crypto.randomInt(0, 100000000)).padStart(8, '0');
        await store.update('accounts', account.id, { resetCode: code, resetExpires: clock.now() + RESET_MS });
        await mailer.send({ to: account.email, kind: 'reset', code });
        return send(202, {});
      }

      if (post && path === '/password-reset/confirm') {
        const { email, code, password } = body;
        if (typeof email !== 'string' || typeof code !== 'string' || !isPassword(password)) return send(400, { error: 'invalid fields' });
        const account = await findByEmail(email);
        if (!account || !account.resetCode || account.resetCode !== code || account.resetExpires <= clock.now()) {
          return send(400, { error: 'invalid or expired code' });
        }
        const salt = crypto.randomBytes(16).toString('hex');
        await store.update('accounts', account.id, { salt, passwordHash: hashPassword(password, salt), resetCode: null, resetExpires: null });
        return send(204);
      }

      const known = (req.method === 'GET' && (path === '/me' || path === '/admin/users'))
        || (post && (path === '/password' || /^\/admin\/users\/[^/]+\/(disable|enable)$/.test(path)));
      if (!known) return send(404, { error: 'not found' });

      const me = await currentAccount(req);
      if (!me) return send(401, { error: 'not signed in' });

      if (path === '/me') return send(200, publicView(me));

      if (path === '/password') {
        if (typeof body.current !== 'string' || !isPassword(body.new)) return send(400, { error: 'invalid fields' });
        if (hashPassword(body.current, me.salt) !== me.passwordHash) return send(403, { error: 'wrong password' });
        const salt = crypto.randomBytes(16).toString('hex');
        await store.update('accounts', me.id, { salt, passwordHash: hashPassword(body.new, salt) });
        return send(204);
      }

      if (!adminEmails.has(me.email)) return send(403, { error: 'admins only' });

      if (path === '/admin/users') {
        const q = new RegExp(url.searchParams.get('q') ?? '', 'i');
        const users = (await store.find('accounts', {}))
          .filter((a) => q.test(a.email) || q.test(a.name))
          .sort((a, b) => a.email.localeCompare(b.email))
          .map((a) => ({ ...publicView(a), disabled: a.disabled }));
        return send(200, { users });
      }

      const [, , , id, action] = path.split('/');
      const account = await store.get('accounts', decodeURIComponent(id));
      if (!account) return send(404, { error: 'no such account' });
      await store.update('accounts', account.id, { disabled: action === 'disable' });
      return send(204);
    } catch (error) {
      logger.error('request failed', { method: req.method, path: req.url, error: String(error) });
      if (!res.headersSent) return send(500, { error: 'internal error' });
      res.destroy();
    }
  });
}

module.exports = { createServer, readJson };
