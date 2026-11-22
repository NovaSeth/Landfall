'use strict';

// A problem with what the user typed into the form. Its message is shown to the user as it is.
class ValidationError extends Error {
  constructor(message) {
    super(message);
    this.name = 'ValidationError';
  }
}

// parseRecipients(input) turns the "To" field of the "Send invoice by e-mail" form into [{ name, email }].
function parseRecipients(input) {
  throw new Error('parseRecipients is not implemented yet');
}

module.exports = { ValidationError, parseRecipients };
