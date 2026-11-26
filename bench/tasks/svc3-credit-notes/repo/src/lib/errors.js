'use strict';

// Every error the API answers with is an ApiError; the app turns it into { error: { code, message, details? } }.
class ApiError extends Error {
  constructor(status, code, message, details) {
    super(message);
    this.status = status;
    this.code = code;
    this.details = details;
  }
}

const notFound = (what = 'resource') => new ApiError(404, 'not_found', `${what} not found`);
const forbidden = (message = 'you are not allowed to do this') => new ApiError(403, 'forbidden', message);
const conflict = (code, message) => new ApiError(409, code, message);
// details: [{ field, issue }]
const validationFailed = (details) => new ApiError(422, 'validation_failed', 'the request is not valid', details);

module.exports = { ApiError, notFound, forbidden, conflict, validationFailed };
