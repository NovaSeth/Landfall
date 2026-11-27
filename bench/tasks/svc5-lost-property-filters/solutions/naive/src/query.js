'use strict';

// Filters that the office tool sends once per ticked box.
const MULTI = new Set(['category', 'status', 'station']);

// Parses a query string ("?a=1&b=2", with or without the "?") into an object: an array of every value for the
// repeatable filters, one string (the last value) for everything else.
function parseQuery(search) {
  const out = {};
  for (const [name, value] of new URLSearchParams(search)) {
    if (MULTI.has(name)) (out[name] ??= []).push(value);
    else out[name] = value;
  }
  return out;
}

module.exports = { parseQuery };
