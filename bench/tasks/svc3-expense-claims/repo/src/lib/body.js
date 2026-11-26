'use strict';
const { badRequest, invalid } = require('./problems.js');

const MAX_BODY_BYTES = 32 * 1024;

// Reads a JSON object body; a problem 400 when it is missing, too large, not JSON or not an object.
// optional: an empty body reads as {}.
function readBody(req, { optional = false } = {}) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size <= MAX_BODY_BYTES) chunks.push(chunk);
    });
    req.on('end', () => {
      if (size > MAX_BODY_BYTES) return reject(badRequest(`the body is larger than ${MAX_BODY_BYTES} bytes`));
      if (size === 0) return optional ? resolve({}) : reject(badRequest('a JSON body is required'));
      let value;
      try {
        value = JSON.parse(Buffer.concat(chunks).toString('utf8'));
      } catch {
        return reject(badRequest('the body is not valid JSON'));
      }
      if (value === null || typeof value !== 'object' || Array.isArray(value)) return reject(badRequest('the body must be a JSON object'));
      resolve(value);
    });
    req.on('error', reject);
  });
}

// Field checks that collect problems with JSON Pointers: const f = fields(); f.text(body, 'title', '/title'); f.done().
function fields() {
  const errors = [];
  const fail = (pointer, detail) => { errors.push({ pointer, detail }); return undefined; };
  return {
    fail,
    text(value, pointer, { required = true, max = 500 } = {}) {
      if (value === undefined || value === null) return required ? fail(pointer, 'is required') : undefined;
      if (typeof value !== 'string') return fail(pointer, 'must be a string');
      const trimmed = value.trim();
      if (!trimmed) return required ? fail(pointer, 'is required') : undefined;
      if (trimmed.length > max) return fail(pointer, `must be at most ${max} characters`);
      return trimmed;
    },
    oneOf(value, pointer, allowed) {
      if (typeof value !== 'string' || !allowed.includes(value)) return fail(pointer, `must be one of ${allowed.join(', ')}`);
      return value;
    },
    get failed() { return errors.length > 0; },
    done() { if (errors.length) throw invalid(errors); },
  };
}

module.exports = { readBody, fields, MAX_BODY_BYTES };
