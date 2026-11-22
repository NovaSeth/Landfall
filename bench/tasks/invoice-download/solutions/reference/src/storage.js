'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');

// Names of the PDF files stored for one customer, sorted. An unknown customer has no invoices.
async function listInvoices(storageDir, customerId) {
  try {
    const names = await fs.readdir(path.join(storageDir, customerId));
    return names.filter((name) => name.toLowerCase().endsWith('.pdf')).sort();
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

// Bytes of one stored invoice, or null when the customer has no invoice with that name.
// The name must be a plain file name: anything that could address another directory is treated as "no such invoice".
async function readInvoice(storageDir, customerId, name) {
  if (!name || name !== path.basename(name) || name === '.' || name === '..' || name.includes('\0') || name.includes('\\')) return null;
  const customerDir = path.resolve(storageDir, customerId);
  const file = path.resolve(customerDir, name);
  if (path.dirname(file) !== customerDir) return null;
  try {
    return await fs.readFile(file);
  } catch (error) {
    if (error.code === 'ENOENT' || error.code === 'EISDIR' || error.code === 'ENOTDIR') return null;
    throw error;
  }
}

module.exports = { listInvoices, readInvoice };
