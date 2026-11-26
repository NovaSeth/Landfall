'use strict';
const crypto = require('node:crypto');

// In-memory document store with the interface of the database client used in production: every method is
// asynchronous and returns copies. Records are selected with filter expressions; see docs/store.md for the language.

class QueryError extends Error {
  constructor(message, filter) {
    super(`${message} in filter: ${filter}`);
    this.name = 'QueryError';
    this.filter = filter;
  }
}

const KEYWORDS = new Set(['AND', 'OR', 'NOT', 'CONTAINS', 'STARTS']);

function tokenize(filter) {
  const tokens = [];
  let i = 0;
  while (i < filter.length) {
    const c = filter[i];
    if (c === ' ' || c === '\t' || c === '\n' || c === '\r') { i += 1; continue; }
    if (c === '-' && filter[i + 1] === '-') {
      const end = filter.indexOf('\n', i);
      i = end === -1 ? filter.length : end + 1;
      continue;
    }
    if (c === '(' || c === ')' || c === '?') { tokens.push({ type: c, at: i }); i += 1; continue; }
    if (c === '=') { tokens.push({ type: 'op', value: '=', at: i }); i += 1; continue; }
    if (c === '!' && filter[i + 1] === '=') { tokens.push({ type: 'op', value: '!=', at: i }); i += 2; continue; }
    if (c === "'") {
      let text = '';
      let j = i + 1;
      for (;;) {
        if (j >= filter.length) throw new QueryError(`unterminated string at ${i}`, filter);
        if (filter[j] === '\\') {
          if (j + 1 >= filter.length) throw new QueryError(`unterminated string at ${i}`, filter);
          text += filter[j + 1];
          j += 2;
          continue;
        }
        if (filter[j] === "'") {
          if (filter[j + 1] === "'") { text += "'"; j += 2; continue; }
          break;
        }
        text += filter[j];
        j += 1;
      }
      tokens.push({ type: 'string', value: text, at: i });
      i = j + 1;
      continue;
    }
    const word = /^[A-Za-z_][A-Za-z0-9_]*/.exec(filter.slice(i, i + 64));
    if (word) {
      const upper = word[0].toUpperCase();
      if (KEYWORDS.has(upper)) tokens.push({ type: upper === 'CONTAINS' || upper === 'STARTS' ? 'op' : upper, value: upper, at: i });
      else tokens.push({ type: 'field', value: word[0], at: i });
      i += word[0].length;
      continue;
    }
    throw new QueryError(`unexpected character ${JSON.stringify(c)} at ${i}`, filter);
  }
  return tokens;
}

// Parses a filter into a predicate over records. `params` fill the "?" placeholders in order.
function compile(filter, params = []) {
  if (typeof filter !== 'string') throw new QueryError('the filter is not a string', String(filter));
  const tokens = tokenize(filter);
  let pos = 0;
  let param = 0;
  const peek = () => tokens[pos];
  const take = (type) => {
    const token = tokens[pos];
    if (!token || token.type !== type) throw new QueryError(`expected ${type} at ${token ? token.at : 'end'}`, filter);
    pos += 1;
    return token;
  };

  function value() {
    const token = peek();
    if (token && token.type === 'string') { pos += 1; return token.value; }
    if (token && token.type === '?') {
      pos += 1;
      if (param >= params.length) throw new QueryError('not enough parameters', filter);
      const v = params[param];
      param += 1;
      if (typeof v !== 'string') throw new QueryError('parameters must be strings', filter);
      return v;
    }
    throw new QueryError(`expected a value at ${token ? token.at : 'end'}`, filter);
  }

  function condition() {
    const token = peek();
    if (token && token.type === 'NOT') { pos += 1; const inner = condition(); return (r) => !inner(r); }
    if (token && token.type === '(') { pos += 1; const inner = or(); take(')'); return inner; }
    const field = take('field').value;
    const op = take('op').value;
    const v = value();
    const text = (r) => (r[field] === undefined || r[field] === null ? '' : String(r[field]));
    switch (op) {
      case '=': return (r) => text(r) === v;
      case '!=': return (r) => text(r) !== v;
      case 'CONTAINS': return (r) => text(r).toLowerCase().includes(v.toLowerCase());
      case 'STARTS': return (r) => text(r).toLowerCase().startsWith(v.toLowerCase());
      default: throw new QueryError(`unknown operator ${op}`, filter);
    }
  }
  function and() {
    let left = condition();
    while (peek() && peek().type === 'AND') { pos += 1; const l = left; const r = condition(); left = (x) => l(x) && r(x); }
    return left;
  }
  function or() {
    let left = and();
    while (peek() && peek().type === 'OR') { pos += 1; const l = left; const r = and(); left = (x) => l(x) || r(x); }
    return left;
  }

  const predicate = or();
  if (pos !== tokens.length) throw new QueryError(`unexpected ${tokens[pos].type} at ${tokens[pos].at}`, filter);
  if (param !== params.length) throw new QueryError('too many parameters', filter);
  return predicate;
}

function createStore() {
  const collections = new Map();
  const copy = (value) => structuredClone(value);
  const roundTrip = () => new Promise((resolve) => setImmediate(resolve));
  const of = (name) => {
    if (!collections.has(name)) collections.set(name, []);
    return collections.get(name);
  };

  return {
    // Adds a record and resolves to it, with an `id` when it had none.
    async insert(collection, record) {
      await roundTrip();
      const stored = { id: record.id ?? crypto.randomUUID(), ...copy(record) };
      of(collection).push(stored);
      return copy(stored);
    },
    // The records that match the filter, in insertion order. Rejects with a QueryError for a filter that does not
    // parse or whose parameters do not fit.
    async find(collection, filter, params = []) {
      await roundTrip();
      const match = compile(filter, params);
      return of(collection).filter(match).map(copy);
    },
    // The number of records that match the filter.
    async count(collection, filter, params = []) {
      await roundTrip();
      const match = compile(filter, params);
      return of(collection).filter(match).length;
    },
  };
}

module.exports = { createStore, compile, QueryError };
