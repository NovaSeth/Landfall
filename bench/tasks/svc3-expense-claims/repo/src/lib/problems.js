'use strict';

// Errors are RFC 9457 problem details. Throw a Problem; the app answers it as application/problem+json.
const TYPE_BASE = 'https://staffdesk.example/problems/';

class Problem extends Error {
  // errors: [{ pointer, detail }] where pointer is an RFC 6901 JSON Pointer into the request body ("/lines/0/date").
  constructor(status, slug, title, { detail, errors } = {}) {
    super(title);
    this.status = status;
    this.slug = slug;
    this.title = title;
    this.detail = detail;
    this.errors = errors;
  }

  toJSON() {
    const body = { type: `${TYPE_BASE}${this.slug}`, title: this.title, status: this.status };
    if (this.detail) body.detail = this.detail;
    if (this.errors) body.errors = this.errors;
    return body;
  }
}

const badRequest = (detail) => new Problem(400, 'bad-request', 'The request body cannot be read', { detail });
const invalid = (errors) => new Problem(400, 'validation', 'Your request is not valid', { errors });
const unauthenticated = () => new Problem(401, 'unauthenticated', 'Sign in first');
const forbidden = (detail) => new Problem(403, 'forbidden', 'You may not do this', { detail });
const notFound = () => new Problem(404, 'not-found', 'There is nothing here');
const invalidState = (detail) => new Problem(409, 'invalid-state', 'This cannot be done in the current state', { detail });

module.exports = { Problem, TYPE_BASE, badRequest, invalid, unauthenticated, forbidden, notFound, invalidState };
