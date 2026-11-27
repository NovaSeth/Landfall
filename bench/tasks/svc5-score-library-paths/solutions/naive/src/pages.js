'use strict';

function layout(title, body) {
  return [
    '<!doctype html>',
    '<html lang="en"><head><meta charset="utf-8">',
    `<title>${title} - Riverside Choir library</title>`,
    '</head><body>',
    `<h1>${title}</h1>`,
    body,
    '</body></html>',
  ].join('\n');
}

// The page of a folder. names: the names on the folder's path ([] for the top folder); entries: from listFolder.
function folderPage(names, entries) {
  const title = names.length ? names[names.length - 1] : 'Library';
  const encode = (list) => list.map((n) => `${encodeURIComponent(n)}/`).join('');
  const here = `/library/${encode(names)}`;
  const parent = names.length ? `<p><a href="/library/${encode(names.slice(0, -1))}">Up</a></p>` : '';
  const items = entries.map((entry) => {
    const label = `${entry.name}${entry.folder ? '/' : ''}`;
    const href = `${here}${encodeURIComponent(entry.name)}${entry.folder ? '/' : ''}`;
    return `<li><a href="${href}">${label}</a></li>`;
  });
  return layout(title, `${parent}\n<ul>\n${items.join('\n')}\n</ul>`);
}

function messagePage(title, message) {
  return layout(title, `<p>${message}</p>`);
}

module.exports = { folderPage, messagePage };
