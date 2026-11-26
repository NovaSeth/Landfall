'use strict';
const http = require('node:http');
const { ApiError, notFound } = require('./lib/errors.js');
const { readJson } = require('./lib/request.js');
const { signedIn } = require('./lib/access.js');
const workspaces = require('./modules/workspaces.js');
const members = require('./modules/members.js');
const tokens = require('./modules/tokens.js');
const invites = require('./modules/invites.js');

// Every module exports `routes`: [method, pattern, handler]; patterns have :name parameters. A handler resolves to
// { status, body } (no body for 204) or throws an ApiError.
const MODULES = [workspaces, members, tokens, invites];

const quiet = { info() {}, warn() {}, error() {} };

function compile(pattern) {
  const names = [];
  const re = new RegExp(`^${pattern.replace(/:([a-zA-Z]+)/g, (_, n) => { names.push(n); return '([^/]+)'; })}$`);
  return (path) => {
    const m = re.exec(path);
    if (!m) return null;
    const params = {};
    names.forEach((n, i) => { params[n] = m[i + 1]; });
    return params;
  };
}

// createApp(deps) returns an http.Server; the caller decides when to listen. See docs/conventions.md.
function createApp({ store, users, sessions, mailer, clock = { now: () => Date.now() }, logger = quiet, config = {} }) {
  const deps = { store, users, sessions, mailer, clock, logger, config: { publicUrl: 'http://localhost:3000', ...config } };
  const routes = MODULES.flatMap((m) => m.routes).map(([method, pattern, handler]) => ({ method, match: compile(pattern), handler }));

  const send = (res, status, body) => {
    if (body === undefined) { res.writeHead(status, { 'cache-control': 'no-store' }); return res.end(); }
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
    res.end(JSON.stringify(body));
  };

  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      if (req.method === 'GET' && url.pathname === '/health') return send(res, 200, { ok: true });
      let found = null;
      for (const r of routes) {
        if (r.method !== req.method) continue;
        const params = r.match(url.pathname);
        if (params) { found = { r, params }; break; }
      }
      if (!found) throw notFound('endpoint');
      const ctx = { req, params: found.params, query: url.searchParams, deps, body: () => readJson(req), now: () => new Date(clock.now()).toISOString() };
      ctx.user = () => signedIn(ctx);
      const { status, body } = await found.r.handler(ctx);
      return send(res, status, body);
    } catch (error) {
      if (error instanceof ApiError) {
        const body = { code: error.code, message: error.message };
        if (error.fields) body.fields = error.fields;
        return send(res, error.status, body);
      }
      logger.error('request failed', { method: req.method, path: req.url, error: String(error && error.stack) });
      if (res.headersSent) return res.destroy();
      return send(res, 500, { code: 'internal', message: 'something went wrong' });
    }
  });
}

module.exports = { createApp };
