'use strict';
// The old gateway's template engine. {{name}} inserts a value HTML-escaped; {{{name}}} inserts it as it is.
function esc(v) {
  return String(v == null ? '' : v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function render(template, data) {
  return template
    .replace(/\{\{\{\s*(\w+)\s*\}\}\}/g, function (_, k) { return data[k] == null ? '' : String(data[k]); })
    .replace(/\{\{\s*(\w+)\s*\}\}/g, function (_, k) { return esc(data[k]); });
}

module.exports = { render: render };
