'use strict';
// The old hand-rolled router (being retired). Routes are regular expressions; handlers take (ctx, done) and call
// done(err, status, body, headers). Every response goes out with Cache-Control: no-store.
const http = require('node:http');

function createRouter({ apiKeys }) {
  const routes = [];

  function reply(res, status, body, headers = {}) {
    const isText = typeof body === 'string';
    res.writeHead(status, {
      'content-type': isText ? 'text/plain; charset=utf-8' : 'application/json; charset=utf-8',
      'cache-control': 'no-store',
      ...headers,
    });
    res.end(body === undefined ? undefined : isText ? body : JSON.stringify(body));
  }

  function readBody(req, cb) {
    let data = '';
    req.on('data', (chunk) => { data += chunk; });
    req.on('end', () => {
      if (data.length > 64 * 1024) return cb(null, undefined);
      try { cb(null, JSON.parse(data)); } catch { cb(null, undefined); }
    });
  }

  return {
    add(method, regex, options, handler) {
      routes.push({ method, regex, options, handler });
    },
    server() {
      return http.createServer((req, res) => {
        const path = req.url.split('?')[0];
        const query = new URLSearchParams(req.url.split('?')[1] ?? '');
        const route = routes.find((r) => r.method === req.method && r.regex.test(path));
        if (!route) return reply(res, 404, { error: 'NOT_FOUND', detail: 'no such route' });
        const auth = /^Bearer (.+)$/.exec(req.headers.authorization ?? '');
        const who = auth ? apiKeys.lookup(auth[1]) : null;
        if (!who) return reply(res, 401, { error: 'UNAUTHENTICATED', detail: 'a valid API key is required' });
        if (route.options.write && who.role !== 'clerk') return reply(res, 403, { error: 'FORBIDDEN', detail: 'this key is read-only' });
        const run = (body) => {
          const ctx = { who, params: route.regex.exec(path).slice(1), query, body };
          route.handler(ctx, (err, status, payload, headers) => {
            if (err) return reply(res, 500, { error: 'INTERNAL', detail: err.message });
            return reply(res, status, payload, headers);
          });
        };
        if (route.options.body) readBody(req, (err, body) => run(body));
        else run(undefined);
      });
    },
  };
}

module.exports = { createRouter };
