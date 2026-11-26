'use strict';

// An error the API answers with: { error: code, fields? }.
class HttpError extends Error {
  constructor(status, code, fields) {
    super(code);
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

const unauthenticated = () => new HttpError(401, 'unauthenticated');
const forbidden = () => new HttpError(403, 'forbidden');
const notFound = () => new HttpError(404, 'not_found');
// fields: { <parameter or field name>: '<what is wrong>' }
const invalid = (fields) => new HttpError(400, 'validation_failed', fields);

function sendJson(res, status, body) {
  res.writeHead(status, { 'content-type': 'application/json; charset=utf-8', 'cache-control': 'no-store' });
  res.end(JSON.stringify(body));
}

module.exports = { HttpError, unauthenticated, forbidden, notFound, invalid, sendJson };
