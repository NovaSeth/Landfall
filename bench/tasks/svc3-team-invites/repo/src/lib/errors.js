'use strict';

// Errors answer { code, message } (and `fields` for invalid input) with the matching status.
class ApiError extends Error {
  constructor(status, code, message, fields) {
    super(message);
    this.status = status;
    this.code = code;
    this.fields = fields;
  }
}

const unauthorized = () => new ApiError(401, 'unauthorized', 'sign in first');
const forbidden = (message = 'your role does not allow this') => new ApiError(403, 'forbidden', message);
const notFound = (what = 'resource') => new ApiError(404, 'not_found', `${what} not found`);
const conflict = (message) => new ApiError(409, 'conflict', message);
// fields: [{ name, reason }]
const invalidInput = (fields) => new ApiError(422, 'invalid_input', 'some fields are not valid', fields);

module.exports = { ApiError, unauthorized, forbidden, notFound, conflict, invalidInput };
