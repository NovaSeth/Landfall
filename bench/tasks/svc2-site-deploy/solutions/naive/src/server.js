'use strict';
const http = require('node:http');
const crypto = require('node:crypto');
const fs = require('node:fs');
const path = require('node:path');
const zlib = require('node:zlib');

const MAX_JSON_BYTES = 16 * 1024;
const MAX_UPLOAD = 10 * 1024 * 1024;
const MAX_FILES = 2000;
const MAX_BYTES = 50 * 1024 * 1024;
const silentLogger = { info() {}, warn() {}, error() {} };
const NAME = /^[a-z0-9]+(-[a-z0-9]+)*$/;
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

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size <= MAX_UPLOAD) chunks.push(chunk);
    });
    req.on('end', () => (size > MAX_UPLOAD ? reject(new HttpError(413, 'upload too large')) : resolve(Buffer.concat(chunks))));
    req.on('error', reject);
  });
}

const str = (buf, start, len) => {
  const s = buf.subarray(start, start + len);
  const nul = s.indexOf(0);
  return s.subarray(0, nul === -1 ? len : nul).toString('utf8');
};
const num = (buf, start, len) => parseInt(str(buf, start, len).trim() || '0', 8);

function checksumOk(block) {
  let sum = 0;
  for (let i = 0; i < 512; i++) sum += i >= 148 && i < 156 ? 32 : block[i];
  return sum === num(block, 148, 8);
}

function parsePax(data) {
  const out = {};
  let pos = 0;
  while (pos < data.length) {
    const sp = data.indexOf(32, pos);
    if (sp === -1) break;
    const len = parseInt(data.toString('utf8', pos, sp), 10);
    if (!len) break;
    const rec = data.toString('utf8', sp + 1, pos + len - 1);
    const eq = rec.indexOf('=');
    out[rec.slice(0, eq)] = rec.slice(eq + 1);
    pos += len;
  }
  return out;
}

// Unpacks a tar buffer into dir.
function untar(tar, dir) {
  let pos = 0;
  let pax = {};
  let files = 0;
  let bytes = 0;
  const seen = new Map();
  for (;;) {
    if (pos + 512 > tar.length) throw new HttpError(400, 'truncated archive');
    const block = tar.subarray(pos, pos + 512);
    if (block.every((b) => b === 0)) break;
    if (!checksumOk(block) || str(block, 257, 6) !== 'ustar') throw new HttpError(400, 'not a tar archive');
    const type = String.fromCharCode(block[156]);
    let name = str(block, 0, 100);
    const prefix = str(block, 345, 155);
    if (prefix) name = `${prefix}/${name}`;
    let linkname = str(block, 157, 100);
    let size = num(block, 124, 12);
    const mode = num(block, 100, 8);
    if (type !== 'x' && type !== 'g') {
      if (pax.path) name = pax.path;
      if (pax.linkpath) linkname = pax.linkpath;
      if (pax.size) size = Number(pax.size);
      pax = {};
    }
    pos += 512;
    if (pos + size > tar.length) throw new HttpError(400, 'truncated archive');
    const data = tar.subarray(pos, pos + size);
    pos += Math.ceil(size / 512) * 512;

    if (name.startsWith('./')) name = name.slice(2);
    if (name.endsWith('/')) name = name.slice(0, -1);
    const target = path.join(dir, name);
    if (type === 'x') {
      pax = parsePax(data);
    } else if (type === '5') {
      if (name) fs.mkdirSync(target, { recursive: true, mode });
    } else if (type === '0' || type === '\0') {
      if (!seen.has(name)) files++;
      bytes += size - (seen.get(name) || 0);
      seen.set(name, size);
      if (files > MAX_FILES || bytes > MAX_BYTES) throw new HttpError(413, 'archive too large');
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.writeFileSync(target, data, { mode });
    } else if (type === '2') {
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.rmSync(target, { force: true });
      fs.symlinkSync(linkname, target);
    } else if (type === '1') {
      const source = path.join(dir, linkname);
      const linkSize = fs.statSync(source).size;
      if (!seen.has(name)) files++;
      bytes += linkSize - (seen.get(name) || 0);
      seen.set(name, linkSize);
      if (files > MAX_FILES || bytes > MAX_BYTES) throw new HttpError(413, 'archive too large');
      fs.mkdirSync(path.dirname(target), { recursive: true });
      fs.rmSync(target, { force: true });
      fs.linkSync(source, target);
    }
  }
  if (files === 0) throw new HttpError(400, 'the archive holds no file');
  return { files, bytes };
}

// createServer(deps) returns an http.Server; the caller decides when to listen. docs/spec.md describes every route
// and every dependency: root, apiKeys, clock, ids, logger, config.
function createServer({
  root,
  apiKeys,
  clock = { now: () => Date.now() },
  ids = { next: () => crypto.randomUUID() },
  logger = silentLogger,
  config = {},
}) {
  const baseUrl = config.baseUrl ?? 'http://localhost:8080';
  const sites = new Map();
  const deploys = new Map();

  function auth(req) {
    const header = req.headers.authorization || '';
    const user = header.startsWith('Bearer ') ? apiKeys.userFor(header.slice(7)) : null;
    if (!user) throw new HttpError(401, 'unauthorized');
    return user;
  }

  function owned(req, name) {
    const user = auth(req);
    const site = sites.get(name);
    if (!site) throw new HttpError(404, 'site not found');
    if (site.owner !== user) throw new HttpError(403, 'forbidden');
    return site;
  }

  return http.createServer(async (req, res) => {
    const send = (status, body, headers = {}) => {
      res.writeHead(status, { 'content-type': 'application/json', 'cache-control': 'no-store', ...headers });
      res.end(body === undefined ? undefined : JSON.stringify(body));
    };
    try {
      const url = req.url.split('?', 1)[0];
      let m;

      if (req.method === 'GET' && url === '/health') return send(200, { ok: true });

      if (req.method === 'POST' && url === '/sites') {
        const user = auth(req);
        const body = await readJson(req);
        const name = body && body.name;
        if (typeof name !== 'string' || name.length < 3 || name.length > 40 || !NAME.test(name)) return send(400, { error: 'invalid name' });
        if (sites.has(name)) return send(409, { error: 'name taken' });
        sites.set(name, { name, owner: user, deploys: [], live: null });
        return send(201, { name, url: `${baseUrl}/s/${name}/` });
      }

      if ((m = /^\/sites\/([^/]+)$/.exec(url)) && req.method === 'DELETE') {
        const site = owned(req, m[1]);
        fs.rmSync(path.join(root, site.name), { recursive: true, force: true });
        for (const id of site.deploys) deploys.delete(id);
        sites.delete(site.name);
        return send(204);
      }

      if ((m = /^\/sites\/([^/]+)\/deploys$/.exec(url))) {
        const site = owned(req, m[1]);
        if (req.method === 'GET') {
          const list = site.deploys.map((id) => deploys.get(id)).reverse()
            .map((d) => ({ deployId: d.deployId, files: d.files, bytes: d.bytes, createdAt: d.createdAt, live: d.deployId === site.live }));
          return send(200, { deploys: list });
        }
        if (req.method === 'POST') {
          const body = await readBody(req);
          let tar;
          try {
            tar = zlib.gunzipSync(body);
          } catch {
            return send(400, { error: 'not a gzip file' });
          }
          const deployId = ids.next();
          const dir = path.join(root, site.name, deployId);
          fs.mkdirSync(dir, { recursive: true });
          const { files, bytes } = untar(tar, dir);
          const deploy = { deployId, site: site.name, dir, files, bytes, createdAt: new Date(clock.now()).toISOString() };
          deploys.set(deployId, deploy);
          site.deploys.push(deployId);
          site.live = deployId;
          return send(201, { deployId, files, bytes, createdAt: deploy.createdAt });
        }
      }

      if ((m = /^\/sites\/([^/]+)\/rollback$/.exec(url)) && req.method === 'POST') {
        const site = owned(req, m[1]);
        const body = await readJson(req);
        if (!body || typeof body.deployId !== 'string') return send(400, { error: 'deployId required' });
        if (!deploys.has(body.deployId)) return send(404, { error: 'deploy not found' });
        site.live = body.deployId;
        return send(200, { deployId: body.deployId });
      }

      if (req.method === 'GET' && (m = /^\/s\/([^/]+)$/.exec(url))) return send(301, { error: 'moved' }, { location: `/s/${m[1]}/` });

      if (req.method === 'GET' && (m = /^\/s\/([^/]+)\/(.*)$/.exec(url))) {
        const site = sites.get(m[1]);
        const deploy = site && site.live && deploys.get(site.live);
        if (!deploy) return send(404, { error: 'not found' });
        let file = decodeURIComponent(m[2]);
        if (file === '' || file.endsWith('/')) file += 'index.html';
        let data;
        try {
          data = fs.readFileSync(path.join(deploy.dir, file));
        } catch {
          return send(404, { error: 'not found' });
        }
        const type = TYPES[path.extname(file).toLowerCase()] || 'application/octet-stream';
        res.writeHead(200, { 'content-type': type, 'content-length': data.length });
        return res.end(data);
      }

      return send(404, { error: 'not found' });
    } catch (error) {
      if (error instanceof HttpError) return send(error.status, { error: error.message });
      logger.error('request failed', { method: req.method, path: req.url, error: String(error) });
      if (!res.headersSent) return send(500, { error: 'internal error' });
      res.destroy();
    }
  });
}

module.exports = { createServer, readJson };
