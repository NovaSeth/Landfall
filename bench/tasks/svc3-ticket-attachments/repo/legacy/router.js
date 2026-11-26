'use strict';
// The old hand-rolled router (being retired). Handlers take (ctx, done) and call done(err, status, body, headers);
// a Buffer body is sent as it is, anything else as JSON. Handlers read request bodies themselves from ctx.req.
const http = require('node:http');

function createRouter({ auth }) {
  const routes = [];
  const reply = (res, status, body, headers = {}) => {
    if (body === undefined) {
      res.writeHead(status, headers);
      return res.end();
    }
    if (Buffer.isBuffer(body)) {
      res.writeHead(status, { 'content-length': body.length, ...headers });
      return res.end(body);
    }
    res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', ...headers });
    return res.end(JSON.stringify(body));
  };
  return {
    add(method, regex, handler) {
      routes.push({ method, regex, handler });
    },
    server() {
      return http.createServer((req, res) => {
        const [path, search = ''] = req.url.split('?');
        const route = routes.find((r) => r.method === req.method && r.regex.test(path));
        if (!route) return reply(res, 404, { error: 'not_found' });
        const token = /^Bearer (.+)$/.exec(req.headers.authorization ?? '');
        const who = token ? auth.lookup(token[1]) : null;
        if (!who) return reply(res, 401, { error: 'unauthenticated' });
        const ctx = { who, req, params: route.regex.exec(path).slice(1), query: new URLSearchParams(search) };
        return route.handler(ctx, (err, status, body, headers) => {
          if (err) return reply(res, 500, { error: 'internal' });
          return reply(res, status, body, headers);
        });
      });
    },
  };
}

module.exports = { createRouter };
