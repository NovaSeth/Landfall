'use strict';
const http = require('node:http');
const https = require('node:https');

// The httpGet used in production (docs/spec.md): one GET, no redirects followed, resolves to
// { status, headers, body }. Without timeoutMs it waits for as long as the connection stays open.
function httpGet(url, { headers = {}, timeoutMs, maxBytes } = {}) {
  return new Promise((resolve, reject) => {
    const target = new URL(url);
    const client = target.protocol === 'https:' ? https : http;
    let timer = null;
    const req = client.get(target, { headers }, (res) => {
      const chunks = [];
      let size = 0;
      const finish = () => {
        clearTimeout(timer);
        resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) });
      };
      res.on('data', (chunk) => {
        if (typeof maxBytes === 'number' && size + chunk.length >= maxBytes) {
          chunks.push(chunk.subarray(0, maxBytes - size));
          size = maxBytes;
          finish();
          res.destroy();
          return;
        }
        chunks.push(chunk);
        size += chunk.length;
      });
      res.on('end', finish);
      res.on('error', reject);
    });
    if (typeof timeoutMs === 'number') {
      timer = setTimeout(() => req.destroy(Object.assign(new Error(`no answer within ${timeoutMs} ms`), { name: 'TimeoutError' })), timeoutMs);
    }
    req.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
  });
}

module.exports = { httpGet };
