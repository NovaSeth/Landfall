'use strict';
const http = require('node:http');
const fs = require('node:fs');
const fsp = require('node:fs/promises');
const path = require('node:path');
const crypto = require('node:crypto');
const { resolveInLibrary, validName, kindOf, listFolder, contentTypeOf } = require('./library.js');
const { folderPage, messagePage } = require('./pages.js');

const MAX_UPLOAD_BYTES = 20 * 1024 * 1024;
const silentLogger = { info() {}, warn() {}, error() {} };

function readCookie(req, name) {
  for (const part of String(req.headers.cookie ?? '').split(';')) {
    const eq = part.indexOf('=');
    if (eq > 0 && part.slice(0, eq).trim() === name) return part.slice(eq + 1).trim();
  }
  return null;
}

// Reads a request body of at most `limit` bytes. Resolves to a Buffer, or to null when the body is larger.
function readBody(req, limit) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    let over = false;
    req.on('data', (chunk) => {
      if (over) return;
      size += chunk.length;
      if (size > limit) {
        over = true;
        chunks.length = 0;
        resolve(null);
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => { if (!over) resolve(Buffer.concat(chunks)); });
    req.on('error', reject);
  });
}

// createServer(deps) returns an http.Server; the caller decides when to listen. See docs/spec.md.
function createServer({ root, sessions, logger = silentLogger }) {
  const libraryRoot = path.resolve(root);

  const html = (res, status, body) => {
    res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    res.end(body);
  };
  const json = (res, status, body, headers = {}) => {
    res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers });
    res.end(JSON.stringify(body));
  };
  const notFound = (res, what) => html(res, 404, messagePage('Not found', `There is nothing at ${what} in the library.`));

  async function show(req, res, rest) {
    const target = resolveInLibrary(libraryRoot, rest);
    if (!target) return notFound(res, 'this address');
    const kind = await kindOf(target.file);
    if (kind === 'folder') return html(res, 200, folderPage(target.names, await listFolder(target.file)));
    if (kind !== 'file') return notFound(res, target.names.join('/'));
    const stat = await fsp.stat(target.file);
    res.writeHead(200, {
      'content-type': contentTypeOf(target.names[target.names.length - 1]),
      'content-length': stat.size,
      'x-content-type-options': 'nosniff',
      'cache-control': 'private, no-cache',
    });
    if (req.method === 'HEAD') return res.end();
    fs.createReadStream(target.file).on('error', () => res.destroy()).pipe(res);
  }

  async function upload(req, res, rest, user) {
    const target = resolveInLibrary(libraryRoot, rest);
    if (!target || target.names.length === 0 || !validName(target.names[target.names.length - 1])) {
      req.resume();
      return json(res, 400, { error: 'not a valid file name' });
    }
    const kind = await kindOf(target.file);
    if (kind === 'folder') {
      req.resume();
      return json(res, 409, { error: 'a folder has this name' });
    }
    for (let i = 1; i < target.names.length; i += 1) {
      if ((await kindOf(path.join(libraryRoot, ...target.names.slice(0, i)))) === 'file') {
        req.resume();
        return json(res, 409, { error: `${target.names.slice(0, i).join('/')} is a file` });
      }
    }
    const body = await readBody(req, MAX_UPLOAD_BYTES);
    if (body === null) {
      req.resume();
      return json(res, 413, { error: 'files may be at most 20 MiB' }, { connection: 'close' });
    }
    await fsp.mkdir(path.dirname(target.file), { recursive: true });
    const temporary = path.join(path.dirname(target.file), `.upload-${crypto.randomBytes(6).toString('hex')}`);
    await fsp.writeFile(temporary, body);
    await fsp.rename(temporary, target.file);
    const libraryPath = target.names.join('/');
    logger.info('file uploaded', { path: libraryPath, size: body.length, by: user.userId });
    json(res, kind === 'file' ? 200 : 201, { path: libraryPath, size: body.length });
  }

  async function remove(req, res, rest, user) {
    const target = resolveInLibrary(libraryRoot, rest);
    if (!target || target.names.length === 0) return json(res, 404, { error: 'no such file' });
    const kind = await kindOf(target.file);
    if (kind === 'folder') return json(res, 409, { error: 'folders cannot be deleted here' });
    if (kind !== 'file') return json(res, 404, { error: 'no such file' });
    await fsp.unlink(target.file);
    logger.info('file deleted', { path: target.names.join('/'), by: user.userId });
    res.writeHead(204, { 'cache-control': 'no-store' });
    res.end();
  }

  return http.createServer(async (req, res) => {
    try {
      const queryAt = req.url.indexOf('?');
      const urlPath = queryAt === -1 ? req.url : req.url.slice(0, queryAt);
      if (urlPath === '/health' && req.method === 'GET') return json(res, 200, { ok: true });
      if (urlPath !== '/library' && !urlPath.startsWith('/library/')) {
        req.resume();
        return html(res, 404, messagePage('Not found', 'There is no such page.'));
      }

      const user = sessions.lookup(readCookie(req, 'sid'));
      if (!user) {
        req.resume();
        return html(res, 401, messagePage('Please sign in', 'Please sign in to use the library.'));
      }
      const rest = urlPath.slice('/library/'.length);

      if (req.method === 'GET' || req.method === 'HEAD') return await show(req, res, rest);
      if (req.method !== 'PUT' && req.method !== 'DELETE') {
        req.resume();
        return html(res, 404, messagePage('Not found', 'There is no such page.'));
      }
      if (user.role !== 'librarian') {
        req.resume();
        return json(res, 403, { error: 'only the librarian can change the library' });
      }
      if (req.method === 'PUT') return await upload(req, res, rest, user);
      return await remove(req, res, rest, user);
    } catch (error) {
      logger.error('request failed', { method: req.method, path: req.url, error: String(error) });
      if (!res.headersSent) return json(res, 500, { error: 'internal error' });
      res.destroy();
    }
  });
}

module.exports = { createServer };
