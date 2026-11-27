'use strict';

// Rule conditions (docs/rules.md). A threshold rule compares one metric of a reading with a number.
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

// Whether a rule matches a reading's values ({ temp: 31.5, humidity: 40 }). A metric the reading does not have
// never matches.
function matches(rule, values) {
  if (!Object.prototype.hasOwnProperty.call(values, rule.metric)) return false;
  return compare(values[rule.metric], rule.op, rule.value);
}

// The condition as people read it in an alert: "temp > 30".
function describe(rule) {
  return `${rule.metric} ${rule.op} ${rule.value}`;
}

module.exports = { METRICS, OPS, compare, matches, describe };
