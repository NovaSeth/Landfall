'use strict';
const { fail } = require('../errors.js');

// Expression conditions (docs/rules.md, "Expression rules"). An expression is parsed into a small tree and the tree
// is evaluated against a reading; nothing in it is ever run as code.
const METRICS = new Set(['temp', 'humidity', 'co2', 'light', 'soil']);
const KEYWORDS = new Set(['and', 'or', 'not']);
const OPERATORS = new Set(['<', '<=', '>', '>=', '==', '!=']);
const MAX_LENGTH = 500;

const isDigit = (c) => c >= '0' && c <= '9';
const isLower = (c) => c >= 'a' && c <= 'z';
const invalid = (why) => fail('invalid_input', `expression: ${why}`, { field: 'body.expression' });

function tokenize(text) {
  const tokens = [];
  let i = 0;
  while (i < text.length) {
    const c = text[i];
    if (c === ' ' || c === '\t') { i += 1; continue; }
    if (c === '(' || c === ')') { tokens.push({ type: c }); i += 1; continue; }
    if (c === '<' || c === '>' || c === '=' || c === '!') {
      const two = text.slice(i, i + 2);
      if (OPERATORS.has(two)) { tokens.push({ type: 'op', value: two }); i += 2; continue; }
      if (c === '<' || c === '>') { tokens.push({ type: 'op', value: c }); i += 1; continue; }
      throw invalid(`unexpected "${c}" at ${i + 1}`);
    }
    if (c === '-' || isDigit(c)) {
      const start = i;
      if (c === '-') i += 1;
      if (!isDigit(text[i] ?? '')) throw invalid(`a number is expected at ${start + 1}`);
      while (isDigit(text[i] ?? '')) i += 1;
      if (text[i] === '.') {
        i += 1;
        if (!isDigit(text[i] ?? '')) throw invalid(`digits are expected after "." at ${i}`);
        while (isDigit(text[i] ?? '')) i += 1;
      }
      tokens.push({ type: 'number', value: Number(text.slice(start, i)) });
      continue;
    }
    if (isLower(c)) {
      const start = i;
      while (isLower(text[i] ?? '') || isDigit(text[i] ?? '')) i += 1; // words may hold digits after a letter: co2
      const word = text.slice(start, i);
      if (KEYWORDS.has(word)) tokens.push({ type: word });
      else if (METRICS.has(word)) tokens.push({ type: 'metric', value: word });
      else throw invalid(`"${word}" is not a metric or keyword`);
      continue;
    }
    throw invalid(`unexpected "${c}" at ${i + 1}`);
  }
  return tokens;
}

// Parses an expression. Resolves to its tree, or throws fail('invalid_input') naming body.expression.
function parseExpression(text) {
  if (typeof text !== 'string' || text.length === 0 || text.length > MAX_LENGTH) throw invalid(`it must have 1 to ${MAX_LENGTH} characters`);
  const tokens = tokenize(text);
  let pos = 0;
  const peek = () => tokens[pos];
  const take = (type) => {
    const token = tokens[pos];
    if (!token || token.type !== type) throw invalid(`${type} expected`);
    pos += 1;
    return token;
  };

  function or() {
    const items = [and()];
    while (peek() && peek().type === 'or') { pos += 1; items.push(and()); }
    return items.length === 1 ? items[0] : { type: 'or', items };
  }
  function and() {
    const items = [not()];
    while (peek() && peek().type === 'and') { pos += 1; items.push(not()); }
    return items.length === 1 ? items[0] : { type: 'and', items };
  }
  function not() {
    if (peek() && peek().type === 'not') { pos += 1; return { type: 'not', item: not() }; }
    return primary();
  }
  function primary() {
    if (peek() && peek().type === '(') {
      pos += 1;
      const inner = or();
      take(')');
      return inner;
    }
    const metric = take('metric').value;
    const op = take('op').value;
    const value = take('number').value;
    return { type: 'cmp', metric, op, value };
  }

  if (tokens.length === 0) throw invalid('it has no comparison');
  const tree = or();
  if (pos !== tokens.length) throw invalid(`unexpected ${tokens[pos].type} after the end`);
  return tree;
}

function compare(left, op, right) {
  switch (op) {
    case '<': return left < right;
    case '<=': return left <= right;
    case '>': return left > right;
    case '>=': return left >= right;
    case '==': return left === right;
    case '!=': return left !== right;
    default: return false;
  }
}

// Whether a tree holds for a reading's values; a comparison whose metric the reading lacks is false.
function evaluate(tree, values) {
  switch (tree.type) {
    case 'or': return tree.items.some((item) => evaluate(item, values));
    case 'and': return tree.items.every((item) => evaluate(item, values));
    case 'not': return !evaluate(tree.item, values);
    case 'cmp': return Object.prototype.hasOwnProperty.call(values, tree.metric) && typeof values[tree.metric] === 'number' && compare(values[tree.metric], tree.op, tree.value);
    default: return false;
  }
}

module.exports = { parseExpression, evaluate, MAX_LENGTH };
