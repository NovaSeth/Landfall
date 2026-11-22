'use strict';

const MAX_JSON_BYTES = 16 * 1024;

class HttpError extends Error {
  constructor(status, message, { close = false } = {}) {
    super(message);
    this.status = status;
    this.close = close; // the request body was not read to the end, so the connection cannot be reused
  }
}

// Reads a small JSON request body. Throws HttpError 400 for a missing, oversized or malformed body.
function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let failed = false;
    req.on('data', (chunk) => {
      if (failed) return;
      size += chunk.length;
      if (size > MAX_JSON_BYTES) {
        failed = true;
        reject(new HttpError(400, 'request body too large', { close: true }));
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (failed) return;
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new HttpError(400, 'request body must be JSON'));
      }
    });
    req.on('error', (error) => { if (!failed) { failed = true; reject(error); } });
  });
}

// RFC 8187 ext-value: UTF-8, percent-encoding everything outside attr-char.
const extValue = (text) => `UTF-8''${encodeURIComponent(text).replace(/['()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`)}`;

// Content-Disposition for a download (RFC 6266): always an attachment, so a stored HTML or SVG file is saved and never
// rendered by the browser. The plain filename is an ASCII fallback without quotes, backslashes or control characters;
// filename* carries the exact name in UTF-8. Neither can break out of its parameter.
function attachmentDisposition(name) {
  const fallback = name.replace(/[^\x20-\x7e]|["\\%]/g, '_').trim() || 'download';
  return `attachment; filename="${fallback}"; filename*=${extValue(name)}`;
}

module.exports = { HttpError, readJson, attachmentDisposition };
