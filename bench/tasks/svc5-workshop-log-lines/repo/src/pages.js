'use strict';

// The owner's log page: one list item per line of the log, oldest first.
function logPage(text) {
  const items = text.split('\n').filter((line) => line !== '').map((line) => `<li><code>${line}</code></li>`);
  return [
    '<!doctype html>',
    '<html lang="en"><head><meta charset="utf-8"><title>Activity log - Spoke &amp; Sprocket</title></head><body>',
    '<h1>Activity log</h1>',
    `<ol class="log">\n${items.join('\n')}\n</ol>`,
    '<p><a href="/admin/log.txt">Download as text</a></p>',
    '</body></html>',
  ].join('\n');
}

module.exports = { logPage };
