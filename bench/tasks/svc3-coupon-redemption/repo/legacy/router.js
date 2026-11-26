'use strict';
// The old hand-rolled router (being retired). Handlers take (ctx, done) and call done(err, status, body).
// The old deployment ran two of these: the checkout listener on the public network and the back-office listener,
// reachable only from the office network.
const http = require('node:http');

function createRouter({ apiKeys }) {
  const routes = [];
  const reply = (res, status, body) => {
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
    res.end(JSON.stringify(body));
  };
  return {
    add(method, regex, handler) {
      routes.push({ method, regex, handler });
    },
    server() {
      return http.createServer((req, res) => {
        const path = req.url.split('?')[0];
        const route = routes.find((r) => r.method === req.method && r.regex.test(path));
        if (!route) return reply(res, 404, { code: 'NOT_FOUND', message: 'no such route' });
        const auth = /^Bearer (.+)$/.exec(req.headers.authorization ?? '');
        const who = auth ? apiKeys.lookup(auth[1]) : null;
        if (!who) return reply(res, 401, { code: 'UNAUTHENTICATED', message: 'sign in first' });
        let data = '';
        req.on('data', (chunk) => { data += chunk; });
        req.on('end', () => {
          let body;
          try { body = data ? JSON.parse(data) : undefined; } catch { body = undefined; }
          const ctx = { who, params: route.regex.exec(path).slice(1).map(decodeURIComponent), body };
          route.handler(ctx, (err, status, payload) => {
            if (err) return reply(res, 500, { code: 'INTERNAL', message: 'something went wrong' });
            return reply(res, status, payload);
          });
        });
      });
    },
  };
}

module.exports = { createRouter };
