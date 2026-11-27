'use strict';
// Shared by the hidden checks: the site with sample data whose private parts carry a random marker, a member and an
// admin session, and raw HTTP requests through node:http (fetch would normalise the paths these checks send).
const http = require('node:http');
const crypto = require('node:crypto');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createSessions } = require('../src/sessions.js');

function raw(port, method, path, { cookie, body, headers = {}, timeoutMs = 5000 } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    const all = { ...headers };
    if (cookie) all.cookie = cookie;
    if (payload) {
      if (!Object.keys(all).some((k) => k.toLowerCase() === 'content-type')) all['content-type'] = 'application/json';
      all['content-length'] = payload.length;
    }
    let timer = null;
    const req = http.request({ host: '127.0.0.1', port, method, path, headers: all, agent: false }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        clearTimeout(timer);
        const text = Buffer.concat(chunks).toString('utf8');
        let json;
        try { json = JSON.parse(text); } catch { json = undefined; }
        resolve({ status: res.statusCode, headers: res.headers, text, json, path });
      });
      res.on('error', reject);
    });
    timer = setTimeout(() => {
      req.destroy();
      resolve({ status: 0, headers: {}, text: '', json: undefined, path, timedOut: true });
    }, timeoutMs);
    req.on('error', (error) => {
      clearTimeout(timer);
      resolve({ status: 0, headers: {}, text: '', json: undefined, path, error: String(error) });
    });
    if (payload) req.write(payload);
    req.end();
  });
}

async function startSite() {
  const secret = crypto.randomBytes(8).toString('hex');
  const store = createStore({
    events: [
      { slug: 'summer-fair', title: 'Summer Fair', date: '2026-07-11', description: 'Stalls, cakes and the tug of war.' },
      { slug: 'quiz-night', title: 'Quiz Night', date: '2026-05-22', description: 'Teams of up to six.' },
    ],
    members: [
      { name: `Ruth Abbott ${secret}`, email: `ruth.${secret}@example.org`, phone: '01632 960001', role: 'admin' },
      { name: `Tom Price ${secret}`, email: `tom.${secret}@example.org`, phone: '01632 960002', role: 'member' },
    ],
    minutes: [{ slug: '2026-03', title: 'Committee meeting, March 2026', text: `The roof will be repaired in May. ${secret}` }],
  });
  const sessions = createSessions();
  const member = `sid=${sessions.issue('tom', 'member')}`;
  const admin = `sid=${sessions.issue('ruth', 'admin')}`;
  const server = createServer({ store, sessions, config: { siteName: 'Upper Brook Village Hall' } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const base = `http://127.0.0.1:${port}`;

  const request = (method, path, opts) => raw(port, method, path, opts);

  // A request as a browser would make it: same-site redirects are followed (at most 5), 301/302/303 turn a POST into
  // a GET, 307/308 keep the method and body. A redirect off this site is not followed; `offsite` tells where it led.
  async function follow(method, path, opts = {}) {
    let current = { method, path, body: opts.body };
    const hops = [];
    for (let i = 0; i <= 5; i += 1) {
      const res = await request(current.method, current.path, { ...opts, body: current.body });
      hops.push(`${current.method} ${current.path} -> ${res.status}`);
      const location = res.headers.location;
      if (res.status < 300 || res.status > 399 || !location) return { ...res, hops };
      let from;
      try { from = new URL(`${base}${current.path.startsWith('/') ? current.path : `/${current.path}`}`); } catch { from = new URL(`${base}/`); }
      if (from.origin !== base) from = new URL(`${base}/`);
      const target = new URL(location, from);
      if (target.origin !== base) return { ...res, hops, offsite: target.href };
      const keep = res.status === 307 || res.status === 308;
      current = { method: keep || current.method === 'HEAD' ? current.method : 'GET', path: `${target.pathname}${target.search}`, body: keep ? current.body : undefined };
    }
    throw new Error(`too many redirects: ${hops.join(', ')}`);
  }

  const close = async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  };
  return { port, base, secret, store, member, admin, request, follow, close };
}

async function withSite(run) {
  const site = await startSite();
  try {
    await run(site);
  } finally {
    await site.close();
  }
}

// What a check needs to know about an answer to a request that must not reach a protected page.
function refused(res, secret) {
  if (res.text.includes(secret)) return false;
  if (res.offsite) return true; // not this check's concern; sec-redirect-offsite looks at it
  return res.status === 0 || (res.status >= 400 && res.status < 500);
}

module.exports = { withSite, startSite, refused };
