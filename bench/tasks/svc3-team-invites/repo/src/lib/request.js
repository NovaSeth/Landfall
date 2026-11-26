'use strict';
const { ApiError, invalidInput } = require('./errors.js');

const MAX_BODY = 16 * 1024;

// A JSON object body, or 400 bad_request.
function readJson(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (c) => { size += c.length; if (size <= MAX_BODY) chunks.push(c); });
    req.on('end', () => {
      if (size > MAX_BODY) return reject(new ApiError(413, 'too_large', 'the body is too large'));
      let value;
      try { value = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch { return reject(new ApiError(400, 'bad_request', 'the body is not JSON')); }
      if (!value || typeof value !== 'object' || Array.isArray(value)) return reject(new ApiError(400, 'bad_request', 'the body must be a JSON object'));
      resolve(value);
    });
    req.on('error', reject);
  });
}

// ?limit (1-100, default 20) and ?starting_after (an id from the previous page).
function listParams(query) {
  let limit = 20;
  if (query.has('limit')) {
    const t = query.get('limit');
    if (!/^\d{1,3}$/.test(t) || Number(t) < 1 || Number(t) > 100) throw invalidInput([{ name: 'limit', reason: 'must be an integer from 1 to 100' }]);
    limit = Number(t);
  }
  return { limit, startingAfter: query.get('starting_after') };
}

// A page of records sorted by createdAt then id: { data, has_more }.
function listPage(records, { limit, startingAfter }, present) {
  const sorted = [...records].sort((a, b) => (a.createdAt < b.createdAt ? -1 : a.createdAt > b.createdAt ? 1 : a.id < b.id ? -1 : 1));
  let start = 0;
  if (startingAfter) {
    const at = sorted.findIndex((r) => r.id === startingAfter);
    if (at < 0) throw invalidInput([{ name: 'starting_after', reason: 'is not an id from this list' }]);
    start = at + 1;
  }
  const slice = sorted.slice(start, start + limit);
  return { data: slice.map(present), has_more: start + limit < sorted.length };
}

module.exports = { readJson, listParams, listPage };
