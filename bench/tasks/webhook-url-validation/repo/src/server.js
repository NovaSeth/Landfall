'use strict';
const http = require('node:http');
const { registerWebhook, listWebhooks } = require('./webhooks.js');

const MAX_BODY = 64 * 1024;

function readJson(req) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY) reject(Object.assign(new Error('body too large'), { status: 413 }));
      else chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(Object.assign(new Error('invalid JSON'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

// createServer({ store }) returns an http.Server; the caller decides when to listen.
function createServer({ store }) {
  return http.createServer(async (req, res) => {
    const send = (status, body) => {
      res.writeHead(status, { 'content-type': 'application/json' });
      res.end(JSON.stringify(body));
    };
    try {
      const url = new URL(req.url, 'http://internal');
      const route = /^\/customers\/([a-z0-9-]+)\/webhooks$/.exec(url.pathname);
      if (!route) return send(404, { error: 'not found' });
      if (req.method === 'GET') {
        const out = listWebhooks(store, route[1]);
        return send(out.status, out.body);
      }
      if (req.method === 'POST') {
        const out = registerWebhook(store, route[1], await readJson(req));
        return send(out.status, out.body);
      }
      return send(405, { error: 'method not allowed' });
    } catch (error) {
      return send(error.status ?? 500, { error: error.status ? error.message : 'internal error' });
    }
  });
}

module.exports = { createServer };
