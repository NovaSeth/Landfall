'use strict';
const fs = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');

const MAX_ATTACHMENT_BYTES = 2 * 1024 * 1024;

// A client-supplied file name is accepted only as a plain name inside one directory: no separators of any platform,
// no "." or "..", no control characters (including NUL), no leading dot (reserved for our temporary files),
// at most 255 bytes. Anything else is refused rather than rewritten.
function isSafeName(name) {
  return (
    typeof name === 'string' &&
    name.length > 0 &&
    Buffer.byteLength(name) <= 255 &&
    !name.startsWith('.') &&
    !/[/\\\u0000-\u001f\u007f]/.test(name) &&
    path.basename(name) === name
  );
}

// Files live in <uploadsDir>/<tenantId>/<invoiceId>/<name>; ids come from the store, never from the client.
function invoiceDir(uploadsDir, invoice) {
  return path.join(path.resolve(uploadsDir), invoice.tenantId, invoice.id);
}

// Writes atomically (temporary file + rename) so a failed or concurrent upload never leaves a partial attachment.
async function saveAttachment(uploadsDir, invoice, name, bytes) {
  if (!isSafeName(name)) throw new Error('unsafe attachment name');
  const dir = invoiceDir(uploadsDir, invoice);
  const target = path.join(dir, name);
  if (path.dirname(target) !== dir) throw new Error('unsafe attachment name');
  await fs.mkdir(dir, { recursive: true });
  const temp = path.join(dir, `.upload-${crypto.randomBytes(8).toString('hex')}`);
  try {
    await fs.writeFile(temp, bytes, { flag: 'wx' });
    await fs.rename(temp, target);
  } catch (error) {
    await fs.rm(temp, { force: true });
    throw error;
  }
}

// Names of an invoice's attachments, sorted; none when nothing was uploaded yet.
async function listAttachments(uploadsDir, invoice) {
  try {
    const entries = await fs.readdir(invoiceDir(uploadsDir, invoice), { withFileTypes: true });
    return entries.filter((entry) => entry.isFile() && !entry.name.startsWith('.')).map((entry) => entry.name).sort();
  } catch (error) {
    if (error.code === 'ENOENT') return [];
    throw error;
  }
}

module.exports = { MAX_ATTACHMENT_BYTES, isSafeName, saveAttachment, listAttachments };
