'use strict';

// A template is parsed once into literal text and placeholders. Rendering puts every value in as it is, in a single
// pass: a value that looks like a placeholder, or like a "$&" pattern of String.prototype.replace, stays literal.
const NAMES = new Set(['name', 'email', 'unsubscribeUrl']);
const FIELD = /^fields\.([A-Za-z0-9_]{1,40})$/;

// The parts of a template, or null when it has an unknown placeholder.
function parseTemplate(text) {
  const parts = [];
  let at = 0;
  while (at < text.length) {
    const open = text.indexOf('{{', at);
    const close = open < 0 ? -1 : text.indexOf('}}', open + 2);
    if (close < 0) {
      parts.push({ text: text.slice(at) });
      break;
    }
    if (open > at) parts.push({ text: text.slice(at, open) });
    const name = text.slice(open + 2, close);
    const field = FIELD.exec(name);
    if (field) parts.push({ field: field[1] });
    else if (NAMES.has(name)) parts.push({ name });
    else return null;
    at = close + 2;
  }
  return parts;
}

function render(parts, recipient, unsubscribeUrl) {
  const fields = recipient.fields ?? {};
  return parts.map((part) => {
    if (part.text !== undefined) return part.text;
    if (part.field !== undefined) return Object.hasOwn(fields, part.field) ? fields[part.field] : '';
    return part.name === 'unsubscribeUrl' ? unsubscribeUrl : recipient[part.name];
  }).join('');
}

// The rendered body; without an {{unsubscribeUrl}} of its own it gets the unsubscribe line appended.
function renderBody(parts, recipient, unsubscribeUrl) {
  const text = render(parts, recipient, unsubscribeUrl);
  return parts.some((part) => part.name === 'unsubscribeUrl') ? text : `${text}\n\nUnsubscribe: ${unsubscribeUrl}`;
}

module.exports = { parseTemplate, render, renderBody };
