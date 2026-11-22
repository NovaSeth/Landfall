# invoice-mailer

Back end of the "Send invoice by e-mail" form in the billing portal.

- `src/send-invoice.js` - `createSendInvoice({ findInvoice, mailer, from })` returns the form handler
  `sendInvoice(form)`, which resolves to `{ status, body }`. A `ValidationError` becomes a 400 response whose
  `error` is shown to the user next to the form.
- `src/recipients.js` - `parseRecipients(input)` turns the "To" field of the form into a list of
  `{ name, email }`, and the `ValidationError` class used for every problem with user input.
- `src/mail.js` - `buildMessage({ from, to, subject, text })` renders the raw RFC 5322 message that is handed to
  the mailer. The recipients returned by `parseRecipients` are written into the `To:` header as they are.

The mailer, the invoice lookup and the sender address are injected, so nothing here talks to a real mail server.

`npm test` runs the tests (Node's built-in runner, no dependencies).
