'use strict';
const { atLeast } = require('./auth.js');

// "jane.doe@example.com" -> "j***@example.com"
function maskEmail(email) {
  if (typeof email !== 'string' || !email.includes('@')) return '';
  const at = email.lastIndexOf('@');
  return `${email.slice(0, 1)}***${email.slice(at)}`;
}

// "+48 601 234 567" -> "***4567"
function maskPhone(phone) {
  if (typeof phone !== 'string') return '';
  const digits = phone.replace(/\D/g, '');
  return digits.length ? `***${digits.slice(-4)}` : '';
}

// A customer's contact details as this staff member may see them: in full for manager and owner, masked for
// support. Packers never get customer contact details (callers do not ask for them).
function contactFor(member, customer) {
  if (atLeast(member, 'manager')) return { email: customer.email ?? '', phone: customer.phone ?? '' };
  return { email: maskEmail(customer.email), phone: maskPhone(customer.phone) };
}

module.exports = { maskEmail, maskPhone, contactFor };
