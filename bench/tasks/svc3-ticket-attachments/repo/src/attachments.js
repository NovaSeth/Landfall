'use strict';
// The attachments module on the app kit (src/kit.js), the document store (src/db.js) and the blob store
// (src/blobs.js). It replaces legacy/attachments.js; docs/spec.md is the contract the help-desk UI relies on.

// Registers the attachment routes on the app. deps: { db, blobs, auth, tickets, clock, logger }.
// eslint-disable-next-line no-unused-vars
function registerAttachments(app, deps) {
  // TODO: port legacy/attachments.js
}

module.exports = { registerAttachments };
