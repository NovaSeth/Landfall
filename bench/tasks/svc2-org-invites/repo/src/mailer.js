'use strict';

// A mailer that keeps messages in memory instead of delivering them, for development and tests. In production the
// service gets the SMTP mailer, which has the same send(message) method.
function createOutbox() {
  const messages = [];
  return {
    messages,
    async send(message) {
      messages.push({ ...message });
    },
  };
}

module.exports = { createOutbox };
