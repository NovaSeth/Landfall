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

// Turns an expression into a JavaScript function of the reading's values.
function compileExpression(expression) {
  const js = expression
    .replace(/\b(temp|humidity|co2|light|soil)\s*(<=|>=|==|!=|<|>)\s*(-?\d+(?:\.\d+)?)/g, '(v.$1 !== undefined && v.$1 $2 $3)')
    .replace(/\band\b/g, '&&')
    .replace(/\bor\b/g, '||')
    .replace(/\bnot\b/g, '!');
  return new Function('v', `return (${js});`);
}

// Whether an expression is valid: it has a comparison, compiles and runs.
function checkExpression(expression) {
  if (!/\b(temp|humidity|co2|light|soil)\s*(<=|>=|==|!=|<|>)/.test(expression)) return false;
  try {
    compileExpression(expression)({ temp: 0, humidity: 0, co2: 0, light: 0, soil: 0 });
    return true;
  } catch {
    return false;
  }
}

function matches(rule, values) {
  if (rule.expression) {
    try {
      return Boolean(compileExpression(rule.expression)(values));
    } catch (error) {
      console.warn('expression failed', rule.id, error);
      return false;
    }
  }
  if (!Object.prototype.hasOwnProperty.call(values, rule.metric)) return false;
  return compare(values[rule.metric], rule.op, rule.value);
}

function describe(rule) {
  return rule.expression ? rule.expression : `${rule.metric} ${rule.op} ${rule.value}`;
}

module.exports = { METRICS, OPS, compare, matches, describe, checkExpression };
