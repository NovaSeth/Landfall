'use strict';

// Parses a query string ("?a=1&b=2", with or without the "?") into an object of strings, one value per name.
function parseQuery(search) {
  return Object.fromEntries(new URLSearchParams(search));
}

module.exports = { parseQuery };
