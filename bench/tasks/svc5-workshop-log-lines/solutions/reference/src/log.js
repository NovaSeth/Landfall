'use strict';

const PLAIN = /^[A-Za-z0-9.\-_:/@+]+$/;
// The longest value written in full. Every validated field is shorter; what is longer (a path from an unknown caller)
// is cut, so nobody can flood the log through one request.
const MAX_VALUE_LENGTH = 2000;
// Characters escaped inside a quoted value: the quote and the escape character itself, every C0 and C1 control
// (line feed, carriage return, ESC, NEL, ...), DEL, the Unicode line and paragraph separators, and the bidirectional
// formatting characters that reorder how a line is displayed.
const hex = (code) => code.toString(16).padStart(4, '0');
const SPECIAL_RANGES = [[0x0, 0x1f], [0x7f, 0x9f], [0x2028, 0x2029], [0x200e, 0x200f], [0x202a, 0x202e], [0x2066, 0x2069]];
const SPECIAL = new RegExp(`["\\\\${SPECIAL_RANGES.map(([a, b]) => `\\u${hex(a)}-\\u${hex(b)}`).join('')}]`, 'g');
const SHORT = { '"': '\\"', '\\': '\\\\', '\n': '\\n', '\r': '\\r', '\t': '\\t' };

function escapeChar(ch) {
  return SHORT[ch] ?? `\\u${ch.charCodeAt(0).toString(16).padStart(4, '0')}`;
}

// One logfmt value (docs/spec.md, The activity log). Quoted values use the usual logfmt escapes (\" \\ \n \r \t
// \uXXXX), so that one event is always one line and a value can never end early or add fields of its own.
function formatValue(value) {
  let text = String(value ?? '');
  if (text.length > MAX_VALUE_LENGTH) text = `${text.slice(0, MAX_VALUE_LENGTH)}...[${text.length - MAX_VALUE_LENGTH} more characters]`;
  return PLAIN.test(text) ? text : `"${text.replace(SPECIAL, escapeChar)}"`;
}

// One logfmt line from an object of fields, in their order.
function formatLine(fields) {
  return Object.entries(fields).map(([key, value]) => `${key}=${formatValue(value)}`).join(' ');
}

// The activity log. Lines are kept in memory, oldest first; production ships text() to the log archive nightly.
function createLog({ clock = { now: () => Date.now() } } = {}) {
  const lines = [];
  return {
    // Records an event. level: 'info' or 'warn'; fields: the event's fields, in the order of the specification.
    write(level, event, fields = {}) {
      lines.push(formatLine({ ts: new Date(clock.now()).toISOString(), level, event, ...fields }));
    },
    // The whole log as text, every line ending with "\n".
    text() {
      return lines.map((line) => `${line}\n`).join('');
    },
  };
}

module.exports = { createLog, formatLine, formatValue, MAX_VALUE_LENGTH };
