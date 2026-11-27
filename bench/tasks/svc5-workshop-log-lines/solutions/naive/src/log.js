'use strict';

const PLAIN = /^[A-Za-z0-9.\-_:/@+]+$/;

// One logfmt value (docs/spec.md, The activity log).
function formatValue(value) {
  // A line break in a value would start a new line in the log: write it as \n.
  const text = String(value ?? '').replace(/\r?\n/g, '\\n');
  return PLAIN.test(text) ? text : `"${text}"`;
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

module.exports = { createLog, formatLine, formatValue };
