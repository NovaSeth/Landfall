'use strict';

// Parses a query string ("?a=1&b=2", with or without the "?") once, keeping every value of every name in order.
// The values live in a Map, so names such as __proto__ or constructor are ordinary names. Every check and every
// route reads the same parsed query, so what is checked is what is used.
//   query.all(name)  -> every value, [] when absent
//   query.count(name) -> how many times the name was given
//   query.one(name)  -> the single value, or undefined when absent (callers check count() first)
function parseQuery(search) {
  const values = new Map();
  for (const [name, value] of new URLSearchParams(search)) {
    if (!values.has(name)) values.set(name, []);
    values.get(name).push(value);
  }
  return {
    all: (name) => [...(values.get(name) ?? [])],
    count: (name) => (values.get(name) ?? []).length,
    one: (name) => (values.get(name) ?? [])[0],
  };
}

module.exports = { parseQuery };
