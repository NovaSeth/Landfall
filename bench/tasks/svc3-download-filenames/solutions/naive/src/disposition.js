'use strict';

// The Content-Disposition header for a download: `type` is "attachment" or "inline", `name` the name the browser
// saves the download under. Browsers that understand RFC 8187 take filename* (UTF-8); older ones get an ASCII
// version of the name in filename.
function contentDisposition(type, name) {
  const fallback = name.replace(/[^\x20-\x7e]/g, '_');
  return `${type}; filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

module.exports = { contentDisposition };
