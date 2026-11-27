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
  const here = names.length ? `/library/${names.join('/')}/` : '/library/';
  const parent = names.length ? `<p><a href="/library/${names.slice(0, -1).map((n) => `${n}/`).join('')}">Up</a></p>` : '';
  const items = entries.map((entry) => {
    const label = `${entry.name}${entry.folder ? '/' : ''}`;
    return `<li><a href="${here}${label}">${label}</a></li>`;
  });
  return layout(title, `${parent}\n<ul>\n${items.join('\n')}\n</ul>`);
}

function messagePage(title, message) {
  return layout(title, `<p>${message}</p>`);
}

module.exports = { folderPage, messagePage };
