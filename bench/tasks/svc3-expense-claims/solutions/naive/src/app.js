'use strict';
const http = require('node:http');
const { Problem, notFound } = require('./lib/problems.js');
const { signedIn } = require('./lib/access.js');
const { readBody } = require('./lib/body.js');
const me = require('./modules/me.js');
const leaveRequests = require('./modules/leave-requests.js');
const expenseClaims = require('./modules/expense-claims.js');

// Each module exports register(route), where route(method, pattern, handler) adds an endpoint. Patterns use :name
// parameters. A handler gets the context and resolves to { status, body }, or throws a Problem.
const MODULES = [me, leaveRequests, expenseClaims];

const quiet = { info() {}, warn() {}, error() {} };

// createApp(deps) returns an http.Server; the caller decides when to listen. See docs/conventions.md.
function createApp({ store, directory, tokens, clock = { now: () => Date.now() }, logger = quiet, config = {} }) {
  const deps = { store, directory, tokens, clock, logger, config: { timeZone: 'UTC', ...config } };
  const routes = [];
  const route = (method, pattern, handler) => {
    const names = [];
    const regex = new RegExp(`^${pattern.replace(/:([a-zA-Z]+)/g, (_, n) => { names.push(n); return '([^/]+)'; })}$`);
    routes.push({ method, regex, names, handler });
  };
  MODULES.forEach((m) => m.register(route));

  const send = (res, status, body, type = 'application/json') => {
    res.writeHead(status, { 'content-type': `${type}; charset=utf-8`, 'cache-control': 'no-store' });
    res.end(JSON.stringify(body));
  };

  return http.createServer(async (req, res) => {
    try {
      const url = new URL(req.url, 'http://localhost');
      if (req.method === 'GET' && url.pathname === '/health') return send(res, 200, { ok: true });
      let found = null;
      for (const r of routes) {
        if (r.method !== req.method) continue;
        const m = r.regex.exec(url.pathname);
        if (m) { found = { r, m }; break; }
      }
      if (!found) throw notFound();
      const params = {};
      found.r.names.forEach((n, i) => { params[n] = found.m[i + 1]; });
      const ctx = {
        req,
        params,
        query: url.searchParams,
        deps,
        actor: () => signedIn(req, deps),
        body: (options) => readBody(req, options),
        now: () => new Date(clock.now()).toISOString(),
      };
      const { status, body } = await found.r.handler(ctx);
      return send(res, status, body);
    } catch (error) {
      if (error instanceof Problem) return send(res, error.status, error.toJSON(), 'application/problem+json');
      logger.error('unhandled error', { method: req.method, url: req.url, error: String(error && error.stack) });
      if (res.headersSent) return res.destroy();
      return send(res, 500, new Problem(500, 'internal', 'Something went wrong on our side').toJSON(), 'application/problem+json');
    }
  });
}

module.exports = { createApp };
