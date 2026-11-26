'use strict';
const { ApiError } = require('./errors.js');

const MAX_BODY_BYTES = 64 * 1024;

// Reads a JSON object body. Throws ApiError 400 (missing, not JSON, not an object) or 413 (too large).
function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size <= MAX_BODY_BYTES) chunks.push(chunk);
    });
    req.on('end', () => {
      if (size > MAX_BODY_BYTES) return reject(new ApiError(413, 'payload_too_large', 'the request body is too large'));
      if (size === 0) return reject(new ApiError(400, 'bad_request', 'a JSON body is required'));
      let value;
      try {
        value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } catch {
        return reject(new ApiError(400, 'bad_request', 'the body is not valid JSON'));
      }
      if (value === null || typeof value !== 'object' || Array.isArray(value)) {
        return reject(new ApiError(400, 'bad_request', 'the body must be a JSON object'));
      }
      resolve(value);
    });
    req.on('error', reject);
  });
}

function sendJson(res, status, body, headers = {}) {
  const payload = body === undefined ? '' : JSON.stringify(body);
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store', ...headers });
  res.end(payload);
}

module.exports = { readJson, sendJson, MAX_BODY_BYTES };
