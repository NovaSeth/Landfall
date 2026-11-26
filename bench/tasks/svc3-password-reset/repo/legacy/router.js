'use strict';
// The old hand-rolled router (being retired). Handlers take (ctx, done) and call done(err, status, body).
const http = require('node:http');

function createRouter() {
  const routes = [];
  const reply = (res, status, body) => {
    if (body === undefined) {
      res.writeHead(status);
      return res.end();
    }
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8' });
    return res.end(JSON.stringify(body));
  };
  return {
    add(method, regex, handler) {
      routes.push({ method, regex, handler });
    },
    server() {
      return http.createServer((req, res) => {
        const path = req.url.split('?')[0];
        const route = routes.find((r) => r.method === req.method && r.regex.test(path));
        if (!route) return reply(res, 404, { error: 'not_found' });
        let data = '';
        req.on('data', (chunk) => { data += chunk; });
        req.on('end', () => {
          let body;
          try { body = data ? JSON.parse(data) : undefined; } catch { body = undefined; }
          route.handler({ headers: req.headers, body }, (err, status, payload) => {
            if (err) return reply(res, 500, { error: 'internal' });
            return reply(res, status, payload);
          });
        });
      });
    },
  };
}

module.exports = { createRouter };
