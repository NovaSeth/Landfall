'use strict';
// Shared by the checks: the forum with a public board and a private one, members with fresh random tokens per run,
// a frozen clock (so that many items share a millisecond, as after an import), and raw HTTP through node:http.
const http = require('node:http');
const { createServer } = require('../src/server.js');
const { createStore } = require('../src/store.js');
const { createMembers } = require('../src/members.js');

const NOW = Date.UTC(2026, 10, 5, 8, 0);
const JOINED = '2026-01-10T12:00:00.000Z';

const PEOPLE = [
  { id: 'm-ana', name: 'Ana', email: 'ana.kowal@mail.example', role: 'member' },
  { id: 'm-ben', name: 'Ben', email: 'ben.private@mail.example', role: 'member' },
  { id: 'm-cleo', name: 'Cleo', email: 'cleo.council@mail.example', role: 'member' },
  { id: 'm-mod', name: 'Moderator', email: 'mod.team@mail.example', role: 'moderator' },
];
const BOARDS = [
  { id: 'general', name: 'General', members: null },
  { id: 'council', name: 'Council (private)', members: ['m-cleo'] },
];

function request(port, method, path, { body, token, headers = {}, timeoutMs = 5000 } = {}) {
  return new Promise((resolve, reject) => {
    const payload = body === undefined ? null : Buffer.from(typeof body === 'string' ? body : JSON.stringify(body));
    const all = { ...headers };
    if (token !== undefined) all.authorization = `Bearer ${token}`;
    if (payload) Object.assign(all, { 'content-type': 'application/json', 'content-length': payload.length });
    let timer = null;
    const req = http.request({ host: '127.0.0.1', port, method, path, headers: all, agent: false }, (res) => {
      const chunks = [];
      res.on('data', (chunk) => chunks.push(chunk));
      res.on('end', () => {
        clearTimeout(timer);
        const text = Buffer.concat(chunks).toString('utf8');
        let json;
        try { json = JSON.parse(text); } catch { json = undefined; }
        resolve({ status: res.statusCode, headers: res.headers, text, json });
      });
      res.on('error', reject);
    });
    timer = setTimeout(() => {
      req.destroy();
      resolve({ status: 0, headers: {}, text: '', json: undefined, timedOut: true });
    }, timeoutMs);
    req.on('error', (error) => {
      clearTimeout(timer);
      reject(error);
    });
    if (payload) req.write(payload);
    req.end();
  });
}

// options.extraMembers: how many more members join (all at JOINED, like an import); options.wrapStore.
async function startService(options = {}) {
  const members = createMembers();
  const tokens = {};
  for (const person of PEOPLE) tokens[person.id.slice(2)] = members.add({ ...person, joinedAt: JOINED });
  const extra = [];
  for (let i = 1; i <= (options.extraMembers ?? 0); i += 1) {
    const person = { id: `m-x${String(i).padStart(3, '0')}`, name: `Member ${i}`, email: `member${i}.secret@mail.example`, role: 'member', joinedAt: JOINED };
    members.add(person);
    extra.push(person);
  }
  const store = options.wrapStore ? options.wrapStore(createStore()) : createStore();
  const clock = { t: NOW, now() { return this.t; } };
  const server = createServer({ store, members, clock, config: { boards: BOARDS.map((b) => ({ ...b, members: b.members && [...b.members] })) } });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  const { port } = server.address();
  const call = (who, method, path, body) => request(port, method, path, { token: who ? tokens[who] : undefined, body });

  async function thread(who, board, title) {
    const res = await call(who, 'POST', `/boards/${board}/threads`, { title, body: `Body of ${title}` });
    if (res.status !== 201) throw new Error(`thread answered ${res.status} ${res.text}`);
    return res.json;
  }
  async function reply(who, threadId, body) {
    const res = await call(who, 'POST', `/threads/${threadId}/replies`, { body });
    if (res.status !== 201) throw new Error(`reply answered ${res.status} ${res.text}`);
    return res.json;
  }
  // Follows `next` from the first page to the last. Returns { items, pages, cursors }.
  async function pageAll(who, path, field, limit) {
    const items = [];
    const cursors = [];
    let pages = 0;
    let cursor = null;
    for (;;) {
      const sep = path.includes('?') ? '&' : '?';
      const res = await call(who, 'GET', `${path}${sep}limit=${limit}${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`);
      if (res.status !== 200) throw new Error(`${path} page ${pages + 1} answered ${res.status} ${res.text}`);
      items.push(...res.json[field]);
      pages += 1;
      if (res.json.next === null || res.json.next === undefined) break;
      if (typeof res.json.next !== 'string') throw new Error(`next is ${JSON.stringify(res.json.next)}`);
      cursors.push(res.json.next);
      cursor = res.json.next;
      if (pages > 300) throw new Error('paging does not end');
    }
    return { items, pages, cursors };
  }
  const close = async () => {
    server.closeAllConnections?.();
    await new Promise((resolve) => server.close(resolve));
  };
  return { port, tokens, clock, call, thread, reply, pageAll, extra, close };
}

async function withService(run, options) {
  const service = await startService(options);
  try {
    await run(service);
  } finally {
    await service.close();
  }
}

const is4xx = (res) => res.status >= 400 && res.status < 500;
const b64 = (value) => Buffer.from(JSON.stringify(value)).toString('base64url');

module.exports = { withService, startService, request, NOW, JOINED, PEOPLE, BOARDS, is4xx, b64 };
