'use strict';
// Request bodies: read with a size bound, then parsed into the submitted fields.

// The largest valid submission is about 95 KiB (10 000 characters percent-encoded as UTF-8); anything far larger is
// not a contact form and is refused while it streams in.
const MAX_BODY_BYTES = 128 * 1024;

class BodyError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

function readBody(req, limit = MAX_BODY_BYTES) {
  return new Promise((resolve, reject) => {
    const declared = Number(req.headers['content-length']);
    if (Number.isFinite(declared) && declared > limit) return reject(new BodyError(413, 'request body too large'));
    const chunks = [];
    let size = 0;
    let settled = false;
    const finish = (fn, value) => {
      if (settled) return;
      settled = true;
      req.removeListener('data', onData);
      fn(value);
    };
    const onData = (chunk) => {
      size += chunk.length;
      if (size > limit) return finish(reject, new BodyError(413, 'request body too large'));
      chunks.push(chunk);
    };
    req.on('data', onData);
    req.on('end', () => finish(resolve, Buffer.concat(chunks)));
    req.on('error', (error) => finish(reject, error));
  });
}

const mediaType = (header) => String(header ?? '').split(';', 1)[0].trim().toLowerCase();

// The submitted fields as an object of strings (or other JSON values), or a BodyError.
function parseFields(type, buffer) {
  const text = buffer.toString('utf8');
  if (type === 'application/x-www-form-urlencoded') {
    const fields = {};
    for (const [key, value] of new URLSearchParams(text)) if (!Object.hasOwn(fields, key)) fields[key] = value;
    return fields;
  }
  let parsed;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new BodyError(400, 'the body is not valid JSON');
  }
  if (parsed === null || typeof parsed !== 'object' || Array.isArray(parsed)) throw new BodyError(400, 'the body must be a JSON object');
  return parsed;
}

module.exports = { readBody, parseFields, mediaType, BodyError, MAX_BODY_BYTES };
