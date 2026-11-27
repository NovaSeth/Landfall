'use strict';

// The error codes of the API and their HTTP status (docs/conventions.md, "Errors"). Route handlers and services
// throw fail(code, message); the app turns that into { "error": { "code", "message" } } with the status below.
const STATUS = Object.freeze({
  invalid_input: 400,
  unauthenticated: 401,
  forbidden: 403,
  not_found: 404,
  conflict: 409,
  precondition_failed: 412,
  payload_too_large: 413,
  rate_limited: 429,
  internal: 500,
});

const DEFAULT_MESSAGE = Object.freeze({
  invalid_input: 'the request is not valid',
  unauthenticated: 'sign in first',
  forbidden: 'not allowed',
  not_found: 'not found',
  conflict: 'the request conflicts with the current state',
  precondition_failed: 'the page has changed since you read it',
  payload_too_large: 'the request body is too large',
  rate_limited: 'too many requests, try again later',
  internal: 'internal error',
});

class AppError extends Error {
  constructor(code, message, details) {
    if (!Object.prototype.hasOwnProperty.call(STATUS, code)) throw new TypeError(`unknown error code ${code}`);
    super(message ?? DEFAULT_MESSAGE[code]);
    this.code = code;
    this.status = STATUS[code];
    this.details = details;
  }
}

const fail = (code, message, details) => new AppError(code, message, details);

module.exports = { AppError, fail, STATUS };
