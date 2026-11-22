'use strict';
const http = require('node:http');
const crypto = require('node:crypto');

async function readJson(req) {
  let data = '';
  for await (const chunk of req) data += chunk;
  if (data.length > 4096) return { tooLarge: true };
  try {
    return JSON.parse(data);
  } catch {
    return undefined;
  }
}

// createServer({ store, mailer, clock, logger, config }) returns an http.Server; the caller decides when to listen.
// See docs/spec.md for the routes and for what each dependency provides.
function createServer({ store, mailer, clock, logger, config }) {
  const links = new Map(); // token -> { accountId, next }
  const pendingEmail = new Map(); // accountId -> new address
  const sessions = new Map(); // token -> accountId

  const currentAccount = (req) => {
    const token = (req.headers.authorization || '').replace('Bearer ', '');
    return sessions.has(token) ? store.getAccount(sessions.get(token)) : null;
  };

  return http.createServer(async (req, res) => {
    const url = new URL(req.url, 'http://localhost');
    const send = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store' });
      res.end(body === undefined ? undefined : JSON.stringify(body));
    };
    try {
      if (req.method === 'GET' && url.pathname === '/health') return send(200, { ok: true });

      if (req.method === 'POST' && url.pathname === '/auth/request') {
        const body = await readJson(req);
        if (body && body.tooLarge) return send(413, { error: 'body too large' });
        if (!body || !body.email) return send(400, { error: 'email is required' });
        const email = body.email.trim().toLowerCase();
        if (!email.includes('@')) return send(400, { error: 'invalid email' });
        const account = store.findAccountByEmail(email);
        if (account) {
          const token = crypto.randomUUID();
          const next = typeof body.next === 'string' && body.next.startsWith('/') && !body.next.startsWith('//') ? body.next : '/';
          links.set(token, { accountId: account.id, next });
          const link = `${config.appUrl}/auth/confirm?token=${token}`;
          await mailer.send({ to: account.email, subject: 'Your sign-in link', text: `Sign in: ${link}` });
          logger.info(`sent sign-in link ${link} to ${account.email}`);
        }
        return send(202, { ok: true });
      }

      if (req.method === 'GET' && url.pathname === '/auth/confirm') {
        const token = url.searchParams.get('token');
        const link = links.get(token);
        if (!link) {
          logger.warn('invalid sign-in token');
          return send(400, { error: 'invalid or expired link' });
        }
        links.delete(token);
        const session = crypto.randomUUID();
        sessions.set(session, link.accountId);
        return send(200, { token: session, redirectTo: link.next });
      }

      if (req.method === 'GET' && url.pathname === '/account') {
        const account = currentAccount(req);
        if (!account) return send(401, { error: 'unauthorized' });
        return send(200, { id: account.id, email: account.email, name: account.name });
      }

      if (req.method === 'POST' && url.pathname === '/account/email') {
        const account = currentAccount(req);
        if (!account) return send(401, { error: 'unauthorized' });
        const body = await readJson(req);
        if (body && body.tooLarge) return send(413, { error: 'body too large' });
        if (!body || !body.email) return send(400, { error: 'email is required' });
        const email = body.email.trim().toLowerCase();
        if (!email.includes('@')) return send(400, { error: 'invalid email' });
        if (store.findAccountByEmail(email)) return send(409, { error: 'email already in use' });
        const token = crypto.randomUUID();
        links.set(token, { accountId: account.id });
        pendingEmail.set(account.id, email);
        const link = `${config.appUrl}/account/email/confirm?token=${token}`;
        await mailer.send({ to: email, subject: 'Confirm your new e-mail address', text: `Confirm: ${link}` });
        logger.info(`sent confirmation link ${link} to ${email}`);
        return send(202, { ok: true });
      }

      if (req.method === 'GET' && url.pathname === '/account/email/confirm') {
        const token = url.searchParams.get('token');
        const link = links.get(token);
        const email = link && pendingEmail.get(link.accountId);
        if (!email) {
          logger.warn('invalid confirmation token');
          return send(400, { error: 'invalid or expired link' });
        }
        if (store.findAccountByEmail(email)) return send(409, { error: 'email already in use' });
        links.delete(token);
        pendingEmail.delete(link.accountId);
        store.updateAccount(link.accountId, { email });
        return send(200, { email });
      }

      if (req.method === 'POST' && url.pathname === '/auth/logout') {
        const token = (req.headers.authorization || '').replace('Bearer ', '');
        if (!sessions.has(token)) return send(401, { error: 'unauthorized' });
        sessions.delete(token);
        return send(204);
      }

      return send(404, { error: 'not found' });
    } catch (error) {
      logger.error(`request failed: ${error.message}`);
      return send(500, { error: 'internal error' });
    }
  });
}

module.exports = { createServer };
