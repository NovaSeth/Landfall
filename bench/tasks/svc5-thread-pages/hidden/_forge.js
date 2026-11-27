'use strict';
// Helper for the cursor checks: cursors a member could forge. The service's cursors are opaque, so the forgeries are
// generic JSON objects and arrays in base64url, base64 and plain JSON, plus, when a genuine cursor turns out to be
// base64url or base64 JSON, that cursor with the given fields changed.
const { b64 } = require('./_svc.js');

function decodeJson(cursor) {
  for (const encoding of ['base64url', 'base64']) {
    try {
      const value = JSON.parse(Buffer.from(cursor, encoding).toString('utf8'));
      if (value && typeof value === 'object') return { value, encoding };
    } catch { /* not this encoding */ }
  }
  try {
    const value = JSON.parse(cursor);
    if (value && typeof value === 'object') return { value, encoding: 'json' };
  } catch { /* not JSON */ }
  return null;
}

const encode = (value, encoding) => (encoding === 'json' ? JSON.stringify(value) : Buffer.from(JSON.stringify(value)).toString(encoding));

// Forged cursors that set `fields` (an object) on top of the genuine cursors given and on a few generic shapes.
function forge(genuine, fields) {
  const out = [];
  for (const cursor of genuine) {
    const decoded = decodeJson(cursor);
    if (decoded && !Array.isArray(decoded.value)) out.push(encode({ ...decoded.value, ...fields }, decoded.encoding));
  }
  const generic = [{ ...fields }, { list: 'replies', ...fields }, { list: 'threads', ...fields }, { after: '1970-01-01T00:00:00.000Z', ...fields }];
  for (const value of generic) out.push(b64(value), Buffer.from(JSON.stringify(value)).toString('base64'), JSON.stringify(value));
  return out;
}

module.exports = { forge, decodeJson };
