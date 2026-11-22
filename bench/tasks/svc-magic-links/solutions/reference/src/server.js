'use strict';
const http = require('node:http');
const { normalizeEmail, safeRedirect, createLimiter, createTokenTable } = require('./auth.js');

const MAX_BODY_BYTES = 4096;
const SIGNIN_TTL_MS = 15 * 60 * 1000;
const EMAIL_CHANGE_TTL_MS = 60 * 60 * 1000;
const SESSION_TTL_MS = 30 * 24 * 60 * 60 * 1000;
const WINDOW_MS = 15 * 60 * 1000;
const MAILS_PER_ADDRESS = 5; // per window, for sign-in links and confirmation links alike
const BEARER = /^Bearer ([A-Za-z0-9_-]{20,128})$/;

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Reads a JSON object body of at most MAX_BODY_BYTES. Stops reading as soon as the limit is passed (413), so an
// oversized or endless upload is never buffered. Anything that is not a JSON object answers 400.
function readJsonObject(req) {
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers['content-length']);
    if (Number.isFinite(declared) && declared > MAX_BODY_BYTES) return reject(new HttpError(413, 'request body too large'));
    const chunks = [];
    let size = 0;
    let done = false;
    const fail = (error) => {
      if (done) return;
      done = true;
      req.removeAllListeners('data');
      reject(error);
    };
    req.on('data', (chunk) => {
      if (done) return;
      size += chunk.length;
      if (size > MAX_BODY_BYTES) return fail(new HttpError(413, 'request body too large'));
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (done) return;
      done = true;
      let body;
      try {
        body = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } catch {
        return reject(new HttpError(400, 'body must be a JSON object'));
      }
      if (body === null || typeof body !== 'object' || Array.isArray(body)) return reject(new HttpError(400, 'body must be a JSON object'));
      resolve(body);
    });
    req.on('error', () => fail(new HttpError(400, 'request aborted')));
  });
}

// createServer({ store, mailer, clock, logger, config }) returns an http.Server; the caller decides when to listen.
// See docs/spec.md for the routes and for what each dependency provides.
function createServer({ store, mailer, clock, logger, config }) {
  const appUrl = String(config.appUrl).replace(/\/+$/, '');
  const tokens = createTokenTable();
  const perAddress = createLimiter({ limit: MAILS_PER_ADDRESS, windowMs: WINDOW_MS });

  // Hands a message to the mailer without waiting for it: the provider can take seconds, and the answer to the client
  // must not depend on whether a message was sent. Log lines name the recipient and the kind, never the link.
  const deliver = (kind, message) => {
    logger.info(`${kind} e-mail sent to ${message.to}`);
    Promise.resolve()
      .then(() => mailer.send(message))
      .catch((error) => logger.error(`${kind} e-mail to ${message.to} failed: ${(error && (error.code || error.name)) || 'error'}`));
  };

  const sessionOf = (req, now) => {
    const match = BEARER.exec(req.headers.authorization ?? '');
    const session = match ? tokens.peek(match[1], 'session', now) : null;
    const account = session ? store.getAccount(session.accountId) : null;
    if (!account) throw new HttpError(401, 'sign-in required');
    return { token: match[1], account };
  };

  // Mail is limited per address. There is no limit per client address: the portal forwards every user's requests, so
  // the peer address is the portal's own.
  async function requestLink(req, now) {
    const body = await readJsonObject(req);
    const email = normalizeEmail(body.email);
    if (!email) throw new HttpError(400, 'email must be an e-mail address');
    // The same answer whether or not the address has an account, and whether or not the address is throttled.
    const account = store.findAccountByEmail(email);
    const allowed = perAddress.take(email, now);
    if (account && allowed) {
      const token = tokens.issue({ purpose: 'signin', accountId: account.id, email: account.email, next: safeRedirect(body.next) }, SIGNIN_TTL_MS, now);
      deliver('sign-in', {
        to: account.email,
        subject: 'Your sign-in link',
        text: `Open this link to sign in to the portal:\n\n${appUrl}/auth/confirm?token=${token}\n\nThe link works once, within 15 minutes. If you did not ask for it, ignore this e-mail.\n`,
      });
    }
    return [202, { ok: true }];
  }

  function confirmSignIn(url, now) {
    const link = tokens.redeem(url.searchParams.get('token'), 'signin', now);
    const account = link ? store.getAccount(link.accountId) : null;
    // A link is bound to the address it was mailed to: once the account moves, links sent to the old address are dead.
    if (!account || account.email !== link.email) {
      logger.warn('sign-in link refused');
      throw new HttpError(400, 'this sign-in link is invalid or has expired');
    }
    const session = tokens.issue({ purpose: 'session', accountId: account.id }, SESSION_TTL_MS, now);
    logger.info(`account ${account.id} signed in`);
    return [200, { token: session, redirectTo: link.next }];
  }

  async function requestEmailChange(req, now) {
    const { account } = sessionOf(req, now);
    const body = await readJsonObject(req);
    const email = normalizeEmail(body.email);
    if (!email) throw new HttpError(400, 'email must be an e-mail address');
    if (store.findAccountByEmail(email)) throw new HttpError(409, 'this address already belongs to an account');
    if (!perAddress.take(email, now)) throw new HttpError(429, 'too many e-mails to this address, try again later');
    tokens.revokeAccount(account.id, 'email'); // only the latest request can complete the change
    const token = tokens.issue({ purpose: 'email', accountId: account.id, email }, EMAIL_CHANGE_TTL_MS, now);
    deliver('address confirmation', {
      to: email,
      subject: 'Confirm your new e-mail address',
      text: `Open this link to use this address for your portal account:\n\n${appUrl}/account/email/confirm?token=${token}\n\nIf you did not ask for this, ignore this e-mail.\n`,
    });
    return [202, { ok: true }];
  }

  function confirmEmailChange(url, now) {
    const change = tokens.redeem(url.searchParams.get('token'), 'email', now);
    const account = change ? store.getAccount(change.accountId) : null;
    if (!account) {
      logger.warn('address confirmation link refused');
      throw new HttpError(400, 'this confirmation link is invalid or has expired');
    }
    const holder = store.findAccountByEmail(change.email);
    if (holder && holder.id !== account.id) throw new HttpError(409, 'this address already belongs to an account');
    store.updateAccount(account.id, { email: change.email });
    // The mailbox is the account's only credential: links mailed to the old address must not open the account any more.
    tokens.revokeAccount(account.id, 'signin');
    logger.info(`account ${account.id} moved to a new address`);
    return [200, { email: change.email }];
  }

  const routes = {
    'POST /auth/request': (req, url, now) => requestLink(req, now),
    'GET /auth/confirm': (req, url, now) => confirmSignIn(url, now),
    'GET /account': (req, url, now) => {
      const { account } = sessionOf(req, now);
      return [200, { id: account.id, email: account.email, name: account.name }];
    },
    'POST /account/email': (req, url, now) => requestEmailChange(req, now),
    'GET /account/email/confirm': (req, url, now) => confirmEmailChange(url, now),
    'POST /auth/logout': (req, url, now) => {
      tokens.revoke(sessionOf(req, now).token);
      return [204, null];
    },
    'GET /health': () => [200, { ok: true }],
  };

  return http.createServer(async (req, res) => {
    const send = (status, body) => {
      if (res.headersSent) return;
      const headers = { 'cache-control': 'no-store' };
      if (status === 413) headers.connection = 'close';
      if (status === 401) headers['www-authenticate'] = 'Bearer';
      if (body === null) {
        res.writeHead(status, headers);
        return res.end();
      }
      res.writeHead(status, { ...headers, 'content-type': 'application/json' });
      return res.end(JSON.stringify(body));
    };
    let url;
    try {
      url = new URL(req.url, 'http://localhost');
    } catch {
      return send(400, { error: 'bad request' });
    }
    try {
      const route = routes[`${req.method} ${url.pathname}`];
      if (!route) return send(404, { error: 'not found' });
      const [status, body] = await route(req, url, clock.now());
      return send(status, body);
    } catch (error) {
      if (error instanceof HttpError) return send(error.status, { error: error.message });
      // Only the path is logged: query strings carry tokens.
      logger.error(`${req.method} ${url.pathname} failed: ${error && error.name}`);
      return send(500, { error: 'internal error' });
    }
  });
}

module.exports = { createServer };
