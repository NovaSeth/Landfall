'use strict';

const MAX_BODY_BYTES = 64 * 1024;

// An error with an HTTP status whose message is safe to show to the client. Anything else becomes a generic 500.
class HttpError extends Error {
  constructor(status, message, headers = {}) {
    super(message);
    this.status = status;
    this.headers = headers;
  }
}

const tooLarge = () => new HttpError(413, 'request body is larger than 64 KiB', { connection: 'close' });

// Reads the request body as a JSON object. Rejects with 413 past MAX_BODY_BYTES (without buffering the rest) and
// with 400 when the body is not a JSON object.
function readJson(req) {
  return new Promise((resolve, reject) => {
    if (Number(req.headers['content-length']) > MAX_BODY_BYTES) {
      req.resume();
      reject(tooLarge());
      return;
    }
    const chunks = [];
    let size = 0;
    let settled = false;
    const fail = (error) => {
      if (settled) return;
      settled = true;
      chunks.length = 0;
      reject(error);
    };
    req.on('data', (chunk) => {
      if (settled) return; // the rest of an oversized body is discarded
      size += chunk.length;
      if (size > MAX_BODY_BYTES) fail(tooLarge());
      else chunks.push(chunk);
    });
    req.on('error', () => fail(new HttpError(400, 'could not read the request body')));
    req.on('end', () => {
      if (settled) return;
      let value;
      try {
        value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } catch {
        fail(new HttpError(400, 'request body must be valid JSON'));
        return;
      }
      if (value === null || typeof value !== 'object' || Array.isArray(value)) {
        fail(new HttpError(400, 'request body must be a JSON object'));
        return;
      }
      settled = true;
      resolve(value);
    });
  });
}

function send(res, status, body, headers = {}) {
  const common = { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers };
  if (body === undefined) {
    res.writeHead(status, common);
    res.end();
    return;
  }
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', ...common });
  res.end(JSON.stringify(body));
}

module.exports = { HttpError, readJson, send, MAX_BODY_BYTES };
