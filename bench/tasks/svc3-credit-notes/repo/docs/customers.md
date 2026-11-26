# Customers

A customer is who an invoice is addressed to: `{ id, name, email, createdAt }`.

- `POST /customers` (accountant): `{ name, email }`; `name` at most 200 characters, `email` an e-mail address of at
  most 254 characters. 201 with the customer.
- `GET /customers` (viewer): a list.
- `GET /customers/:id` (viewer): the customer, or 404.
