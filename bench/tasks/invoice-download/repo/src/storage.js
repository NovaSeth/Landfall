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

module.exports = { listInvoices };
