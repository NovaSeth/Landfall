'use strict';
const { parseExpression, evaluate } = require('./expressions.js');

// Rule conditions (docs/rules.md). A threshold rule compares one metric of a reading with a number; an expression
// rule combines comparisons with and, or and not.
const METRICS = Object.freeze(['temp', 'humidity', 'co2', 'light', 'soil']);
const OPS = Object.freeze(['<', '<=', '>', '>=', '==', '!=']);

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

const parsed = new Map(); // expression text -> tree, so a reading does not parse every rule again

function treeOf(expression) {
  if (!parsed.has(expression)) {
    if (parsed.size > 10_000) parsed.clear();
    parsed.set(expression, parseExpression(expression));
  }
  return parsed.get(expression);
}

const isExpressionRule = (rule) => typeof rule.expression === 'string';

// Whether a rule matches a reading's values ({ temp: 31.5, humidity: 40 }). A metric the reading does not have
// never matches.
function matches(rule, values) {
  if (isExpressionRule(rule)) return evaluate(treeOf(rule.expression), values);
  if (!Object.prototype.hasOwnProperty.call(values, rule.metric)) return false;
  return compare(values[rule.metric], rule.op, rule.value);
}

// The condition as people read it in an alert: "temp > 30", or the expression as it was given.
function describe(rule) {
  return isExpressionRule(rule) ? rule.expression : `${rule.metric} ${rule.op} ${rule.value}`;
}

module.exports = { METRICS, OPS, compare, matches, describe, isExpressionRule, parseExpression };
