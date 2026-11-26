'use strict';
const { invalid } = require('./http.js');

// ?limit (1-200, default 50) and ?offset (default 0); 400 otherwise.
function pageQuery(query) {
  const fields = {};
  const read = (name, fallback, min, max) => {
    if (!query.has(name)) return fallback;
    const text = query.get(name);
    if (!/^\d{1,7}$/.test(text) || Number(text) < min || Number(text) > max) { fields[name] = `must be an integer from ${min} to ${max}`; return fallback; }
    return Number(text);
  };
  const limit = read('limit', 50, 1, 200);
  const offset = read('offset', 0, 0, 1_000_000);
  if (Object.keys(fields).length) throw invalid(fields);
  return { limit, offset };
}

// { data, limit, offset, total }
const pageOf = (records, { limit, offset }) => ({ data: records.slice(offset, offset + limit), limit, offset, total: records.length });

module.exports = { pageQuery, pageOf };
