'use strict';

// The Content-Disposition header for a download: `type` is "attachment" or "inline", `name` the name the browser
// saves the download under.
function contentDisposition(type, name) {
  return `${type}; filename="${name}"`;
}

module.exports = { contentDisposition };
