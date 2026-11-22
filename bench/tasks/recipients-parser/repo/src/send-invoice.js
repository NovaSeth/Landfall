'use strict';
const { ValidationError, parseRecipients } = require('./recipients.js');
const { buildMessage } = require('./mail.js');

// createSendInvoice({ findInvoice, mailer, from }) returns the handler of the "Send invoice by e-mail" form.
// form: { invoiceId, to, subject? }. Resolves to { status, body }.
function createSendInvoice({ findInvoice, mailer, from }) {
  return async function sendInvoice(form) {
    const invoice = await findInvoice(form.invoiceId);
    if (!invoice) return { status: 404, body: { error: 'invoice not found' } };
    try {
      const to = parseRecipients(String(form.to ?? ''));
      if (to.length === 0) return { status: 400, body: { error: 'enter at least one recipient' } };
      const raw = buildMessage({
        from,
        to,
        subject: form.subject || `Invoice ${invoice.number}`,
        text: `Please find invoice ${invoice.number} attached.`,
      });
      await mailer.send({ envelopeTo: to.map((r) => r.email), raw });
      return { status: 202, body: { sent: to.length } };
    } catch (error) {
      if (error instanceof ValidationError) return { status: 400, body: { error: error.message } };
      throw error;
    }
  };
}

module.exports = { createSendInvoice };
