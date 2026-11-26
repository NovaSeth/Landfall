'use strict';
const crypto = require('node:crypto');

// A new record id: a short type prefix and 20 random hex characters, for example "inv_3f9c0a...".
const newId = (prefix) => `${prefix}_${crypto.randomBytes(10).toString('hex')}`;

module.exports = { newId };
