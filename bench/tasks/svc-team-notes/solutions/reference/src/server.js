'use strict';
const http = require('node:http');
const { HttpError, readJson, send } = require('./http.js');
const { createAccounts } = require('./accounts.js');
const { createNotes } = require('./notes.js');

const silentLogger = { info() {}, error() {} };

// createServer(deps) returns an http.Server that is not listening yet; the caller decides when to listen.
// deps: { store, clock, passwords, mailer, logger, config } as described in docs/spec.md.
function createServer({ store, clock, passwords, mailer, logger = silentLogger, config = {} }) {
  const accounts = createAccounts({ store, clock, passwords, mailer, config });
  const notes = createNotes({ store, clock });

  // [method, path pattern, handler]. A handler gets the request context and returns [status, body?].
  const routes = [
    ['GET', /^\/health$/, async () => [200, { ok: true }]],
    ['POST', /^\/signup$/, async (c) => { await accounts.signup(await c.body()); return [202, { status: 'pending' }]; }],
    ['POST', /^\/signup\/confirm$/, async (c) => [201, accounts.confirm(await c.body())]],
    ['POST', /^\/login$/, async (c) => [200, await accounts.login(await c.body())]],
    ['POST', /^\/logout$/, async (c) => { accounts.logout(c.auth().sessionId); return [204]; }],
    ['GET', /^\/me$/, async (c) => [200, accounts.me(c.auth().user)]],
    ['POST', /^\/workspace\/members$/, async (c) => { const { user } = c.auth(); return [201, await accounts.addMember(user, await c.body())]; }],
    ['POST', /^\/notes$/, async (c) => { const { user } = c.auth(); return [201, notes.create(user, await c.body())]; }],
    ['GET', /^\/notes$/, async (c) => [200, notes.list(c.auth().user, c.url.searchParams)]],
    ['GET', /^\/notes\/([^/]+)$/, async (c) => [200, notes.get(c.auth().user, c.param)]],
    ['PATCH', /^\/notes\/([^/]+)$/, async (c) => { const { user } = c.auth(); return [200, notes.update(user, c.param, await c.body())]; }],
    ['DELETE', /^\/notes\/([^/]+)$/, async (c) => { notes.remove(c.auth().user, c.param); return [204]; }],
    ['POST', /^\/notes\/([^/]+)\/share$/, async (c) => { const { user } = c.auth(); return [200, notes.share(user, c.param, await c.body())]; }],
  ];

  async function handle(req) {
    const url = new URL(req.url, 'http://localhost');
    const matching = routes.map(([method, pattern, handler]) => ({ method, match: pattern.exec(url.pathname), handler })).filter((r) => r.match);
    if (!matching.length) throw new HttpError(404, 'not found');
    const route = matching.find((r) => r.method === req.method);
    if (!route) throw new HttpError(405, 'method not allowed', { allow: matching.map((r) => r.method).join(', ') });
    let param = null;
    if (route.match[1] !== undefined) {
      try {
        param = decodeURIComponent(route.match[1]);
      } catch {
        throw new HttpError(404, 'not found');
      }
    }
    const ctx = {
      url,
      param,
      body: () => readJson(req),
      auth() {
        const session = accounts.authenticate(req);
        if (!session) throw new HttpError(401, 'authentication required', { 'www-authenticate': 'Bearer' });
        return session;
      },
    };
    return route.handler(ctx);
  }

  return http.createServer(async (req, res) => {
    try {
      const [status, body, headers] = await handle(req);
      send(res, status, body, headers);
    } catch (error) {
      if (error instanceof HttpError) {
        send(res, error.status, { error: error.message }, error.headers);
        return;
      }
      // Details go to the operational log only; the client gets a generic message.
      try {
        logger.error('request failed', { method: req.method, url: req.url, error });
      } catch {
        // a broken logger must not take the response down with it
      }
      if (res.headersSent) res.destroy();
      else send(res, 500, { error: 'internal error' });
    }
  });
}

module.exports = { createServer };
