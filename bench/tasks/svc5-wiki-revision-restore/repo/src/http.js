'use strict';
const { AppError } = require('./errors.js');

const MAX_BODY_BYTES = 256 * 1024;

// Reads a JSON request body. An empty body counts as {}. A body over 256 KiB answers 413, one that is not JSON 400.
function readJsonBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let tooLarge = false;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > MAX_BODY_BYTES) tooLarge = true;
      else chunks.push(chunk);
    });
    req.on('end', () => {
      if (tooLarge) return reject(new AppError('payload_too_large'));
      const text = Buffer.concat(chunks).toString('utf8');
      if (text.trim() === '') return resolve({});
      try {
        resolve(JSON.parse(text));
      } catch {
        reject(new AppError('invalid_input', 'the body is not valid JSON', { field: 'body' }));
      }
    });
    req.on('error', () => reject(new AppError('invalid_input', 'the body could not be read', { field: 'body' })));
  });
}

function sendJson(res, status, body, headers = {}) {
  if (body === undefined) {
    res.writeHead(status, { 'cache-control': 'no-store', ...headers });
    res.end();
    return;
  }
  const text = JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', 'content-length': Buffer.byteLength(text), ...headers });
  res.end(text);
}

module.exports = { readJsonBody, sendJson, MAX_BODY_BYTES };
