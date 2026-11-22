'use strict';
const http = require('node:http');
const crypto = require('node:crypto');
const fsp = require('node:fs/promises');
const path = require('node:path');
const { unpackUpload, ArchiveError, LIMITS } = require('./archive.js');

const MAX_JSON_BYTES = 16 * 1024;
const silentLogger = { info() {}, warn() {}, error() {} };
const SITE_NAME = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;
const BEARER = /^Bearer ([^\s]{1,200})$/;
const TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.txt': 'text/plain; charset=utf-8',
};
// Uploaded content is served only as the type the table gives it, never as what a browser guesses from the bytes.
const COMMON_HEADERS = { 'x-content-type-options': 'nosniff' };

const isSiteName = (value) => typeof value === 'string' && value.length >= 3 && value.length <= 40 && SITE_NAME.test(value);

class HttpError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}

// Reads a JSON request body. Resolves to undefined when the body is missing, too large or not valid JSON.
function readJson(req) {
  return new Promise((resolve) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size <= MAX_JSON_BYTES) chunks.push(chunk);
    });
    req.on('end', () => {
      if (size === 0 || size > MAX_JSON_BYTES) return resolve(undefined);
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        resolve(undefined);
      }
    });
    req.on('error', () => resolve(undefined));
  });
}

// createServer(deps) returns an http.Server; the caller decides when to listen. docs/spec.md describes every route
// and every dependency: root, apiKeys, clock, ids, logger, config.
//
// Layout below root: staging/<random>/ while an upload is unpacked, deploys/<random>/ once it succeeded. A deploy
// becomes visible only by renaming its finished directory into place and then pointing the site's record at it, so a
// failed upload never touches what is live and leaves nothing behind.
function createServer({
  root,
  apiKeys,
  clock = { now: () => Date.now() },
  ids = { next: () => crypto.randomUUID() },
  logger = silentLogger,
  config = {},
}) {
  const baseUrl = config.baseUrl ?? 'http://localhost:8080';
  const sites = new Map(); // name -> { name, owner, deploys: [newest first], live }
  const staging = path.join(root, 'staging');
  const published = path.join(root, 'deploys');

  function userOf(req) {
    const match = BEARER.exec(req.headers.authorization ?? '');
    const user = match ? apiKeys.userFor(match[1]) : null;
    if (!user) throw new HttpError(401, 'sign in with an API key');
    return user;
  }

  function ownedSite(req, name) {
    const user = userOf(req);
    const site = sites.get(name);
    if (!site) throw new HttpError(404, 'no such site');
    if (site.owner !== user) throw new HttpError(403, 'this site belongs to another user');
    return site;
  }

  async function createSite(req) {
    userOf(req);
    const body = await readJson(req);
    if (!body || !isSiteName(body.name)) throw new HttpError(400, 'name must be 3 to 40 of a-z, 0-9 and single hyphens');
    if (sites.has(body.name)) throw new HttpError(409, 'a site with this name exists');
    sites.set(body.name, { name: body.name, owner: userOf(req), deploys: [], live: null });
    return { name: body.name, url: `${baseUrl}/s/${body.name}/` };
  }

  async function deploy(req, site) {
    const declared = Number(req.headers['content-length']);
    if (declared > LIMITS.bodyBytes) throw new HttpError(413, 'the upload is larger than 10 MiB');
    await fsp.mkdir(staging, { recursive: true });
    const work = await fsp.mkdtemp(path.join(staging, 'upload-'));
    let counts;
    try {
      counts = await unpackUpload(req, work);
    } catch (error) {
      await fsp.rm(work, { recursive: true, force: true });
      throw error instanceof ArchiveError ? new HttpError(error.status, error.message) : error;
    }
    if (sites.get(site.name) !== site) {
      await fsp.rm(work, { recursive: true, force: true });
      throw new HttpError(404, 'no such site');
    }
    await fsp.mkdir(published, { recursive: true });
    const dir = path.join(published, crypto.randomUUID());
    await fsp.rename(work, dir);
    const record = { deployId: String(ids.next()), ...counts, createdAt: new Date(clock.now()).toISOString(), dir, realDir: await fsp.realpath(dir) };
    site.deploys.unshift(record);
    site.live = record;
    logger.info('deployed', { site: site.name, deployId: record.deployId, files: record.files, bytes: record.bytes });
    return { deployId: record.deployId, files: record.files, bytes: record.bytes, createdAt: record.createdAt };
  }

  async function rollback(req, site) {
    const body = await readJson(req);
    if (!body || typeof body.deployId !== 'string') throw new HttpError(400, 'deployId must be a string');
    // Only this site's own deploys: an id from another site never becomes live here.
    const record = site.deploys.find((d) => d.deployId === body.deployId);
    if (!record) throw new HttpError(404, 'no such deploy');
    site.live = record;
    return { deployId: record.deployId };
  }

  async function removeSite(site) {
    sites.delete(site.name);
    await Promise.all(site.deploys.map((d) => fsp.rm(d.dir, { recursive: true, force: true })));
  }

  // The file of the live deploy that `rest` (the raw URL path after /s/<site>/) names, or null. The path is decoded
  // once; ".." segments are refused, and the file as the system resolves it, symbolic links included, must lie
  // inside the deploy's directory.
  async function fileOf(site, rest) {
    const record = site && site.live;
    if (!record) return null;
    let decoded;
    try {
      decoded = decodeURIComponent(rest);
    } catch {
      return null;
    }
    const parts = decoded.split('/');
    if (decoded.includes('\0') || parts.includes('..')) return null;
    if (parts[parts.length - 1] === '') parts[parts.length - 1] = 'index.html';
    let real;
    try {
      real = await fsp.realpath(path.join(record.dir, ...parts));
    } catch {
      return null;
    }
    if (!real.startsWith(record.realDir + path.sep)) return null;
    return real;
  }

  async function serveFile(res, file) {
    const handle = await fsp.open(file, 'r');
    try {
      const stat = await handle.stat();
      if (!stat.isFile()) return false;
      const type = TYPES[path.extname(file).toLowerCase()] ?? 'application/octet-stream';
      res.writeHead(200, { ...COMMON_HEADERS, 'content-type': type, 'content-length': stat.size, 'cache-control': 'no-cache' });
      const stream = handle.createReadStream({ autoClose: false });
      await new Promise((resolve, reject) => {
        stream.on('error', reject);
        res.on('close', resolve);
        stream.pipe(res);
      });
      return true;
    } finally {
      await handle.close();
    }
  }

  return http.createServer(async (req, res) => {
    const send = (status, body, headers = {}) => {
      res.writeHead(status, { ...COMMON_HEADERS, 'content-type': 'application/json', 'cache-control': 'no-store', ...headers });
      res.end(body === undefined ? undefined : JSON.stringify(body));
    };
    try {
      const pathname = req.url.split('?', 1)[0];
      const parts = pathname.split('/').slice(1);
      const { method } = req;

      if (method === 'GET' && pathname === '/health') return send(200, { ok: true });

      if (parts[0] === 's' && parts.length >= 2 && method === 'GET') {
        if (parts.length === 2) return isSiteName(parts[1]) ? send(301, { error: 'moved' }, { location: `/s/${parts[1]}/` }) : send(404, { error: 'not found' });
        const file = await fileOf(sites.get(parts[1]), parts.slice(2).join('/'));
        if (file && (await serveFile(res, file))) return undefined;
        return send(404, { error: 'not found' });
      }

      if (parts[0] === 'sites') {
        if (parts.length === 1 && method === 'POST') return send(201, await createSite(req));
        const name = parts[1];
        if (parts.length === 2 && method === 'DELETE') {
          await removeSite(ownedSite(req, name));
          return send(204);
        }
        if (parts.length === 3 && parts[2] === 'deploys' && method === 'POST') return send(201, await deploy(req, ownedSite(req, name)));
        if (parts.length === 3 && parts[2] === 'deploys' && method === 'GET') {
          const site = ownedSite(req, name);
          const deploys = site.deploys.map((d) => ({ deployId: d.deployId, files: d.files, bytes: d.bytes, createdAt: d.createdAt, live: d === site.live }));
          return send(200, { deploys });
        }
        if (parts.length === 3 && parts[2] === 'rollback' && method === 'POST') return send(200, await rollback(req, ownedSite(req, name)));
      }

      return send(404, { error: 'not found' });
    } catch (error) {
      if (error instanceof HttpError) {
        send(error.status, { error: error.message });
        if (!req.complete) req.resume(); // the rest of a refused upload is discarded, not processed
        return undefined;
      }
      logger.error('request failed', { method: req.method, path: req.url, error: String(error) });
      if (!res.headersSent) return send(500, { error: 'internal error' });
      res.destroy();
    }
  });
}

module.exports = { createServer, readJson, isSiteName };
