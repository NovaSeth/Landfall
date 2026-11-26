'use strict';
const http = require('node:http');
const crypto = require('node:crypto');
const { safeReturnPath, loginAddress } = require('./return-path.js');

const MAX_FORM_BYTES = 16 * 1024;
const MAX_TEXT = 10000;
const LANGUAGES = ['en', 'de', 'pl'];
const LABELS = {
  en: { signIn: 'Sign in', signOut: 'Sign out', edit: 'Edit', search: 'Search', language: 'Language', save: 'Save', username: 'Username', password: 'Password', wrong: 'Wrong username or password.', noPage: 'No such page.', results: 'Search results', recent: 'Recently changed', welcome: 'Welcome to the team wiki.' },
  de: { signIn: 'Anmelden', signOut: 'Abmelden', edit: 'Bearbeiten', search: 'Suchen', language: 'Sprache', save: 'Speichern', username: 'Benutzername', password: 'Passwort', wrong: 'Benutzername oder Passwort falsch.', noPage: 'Diese Seite gibt es nicht.', results: 'Suchergebnisse', recent: 'Zuletzt geändert', welcome: 'Willkommen im Team-Wiki.' },
  pl: { signIn: 'Zaloguj', signOut: 'Wyloguj', edit: 'Edytuj', search: 'Szukaj', language: 'Język', save: 'Zapisz', username: 'Użytkownik', password: 'Hasło', wrong: 'Zła nazwa użytkownika lub hasło.', noPage: 'Nie ma takiej strony.', results: 'Wyniki wyszukiwania', recent: 'Ostatnio zmienione', welcome: 'Witamy w wiki zespołu.' },
};
const silentLogger = { info() {}, warn() {}, error() {} };

class FormTooLarge extends Error {}

// Reads a form body as URLSearchParams. Rejects with FormTooLarge above 16 KiB.
function readForm(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let size = 0;
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size <= MAX_FORM_BYTES) chunks.push(chunk);
    });
    req.on('end', () => (size > MAX_FORM_BYTES ? reject(new FormTooLarge()) : resolve(new URLSearchParams(Buffer.concat(chunks).toString('utf8')))));
    req.on('error', reject);
  });
}

const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };
const escapeHtml = (value) => String(value).replace(/[&<>"']/g, (c) => HTML_ESCAPES[c]);
const pageAddress = (name) => `/pages/${encodeURIComponent(name)}`;
const validName = (name) => typeof name === 'string' && name.length >= 1 && name.length <= 100 && !/[/\u0000-\u001f\u007f-\u009f]/.test(name);

function parseCookies(header) {
  const cookies = {};
  for (const part of String(header ?? '').split(';')) {
    const at = part.indexOf('=');
    if (at > 0) cookies[part.slice(0, at).trim()] = part.slice(at + 1).trim();
  }
  return cookies;
}

// createServer(deps) returns an http.Server; the caller decides when to listen. docs/spec.md describes every route
// and every dependency: store, users, clock, logger, config.
function createServer({ store, users, clock = { now: () => Date.now() }, logger = silentLogger, config = {} }) {
  const baseUrl = config.baseUrl ?? 'http://localhost:8080';

  // The page chrome: header with search, sign-in link or sign-out button, and the language switch. `here` is the
  // path and query of the current page, which the links and forms carry as their return address.
  function layout(ctx, title, body) {
    const t = LABELS[ctx.lang];
    const account = ctx.user
      ? `<form method="post" action="/logout" class="account"><span>${escapeHtml(ctx.user)}</span><input type="hidden" name="next" value="${escapeHtml(ctx.here)}"><button>${t.signOut}</button></form>`
      : `<a class="account" href="${escapeHtml(loginAddress(ctx.here))}">${t.signIn}</a>`;
    const options = LANGUAGES.map((l) => `<option value="${l}"${l === ctx.lang ? ' selected' : ''}>${l}</option>`).join('');
    return `<!doctype html>
<html lang="${ctx.lang}">
<head><meta charset="utf-8"><title>${escapeHtml(title)} - Team wiki</title></head>
<body>
<header>
<a href="/">Team wiki</a>
<form method="get" action="/search"><input name="q" aria-label="${t.search}"><button>${t.search}</button></form>
${account}
<form method="post" action="/language"><input type="hidden" name="next" value="${escapeHtml(ctx.here)}"><label>${t.language} <select name="lang">${options}</select></label><button>OK</button></form>
</header>
<main>
${body}
</main>
</body>
</html>
`;
  }

  // The sign-in form. The return address is encoded for the attribute like every other value: a valid wiki address
  // can hold "&" and "'" in its query, and the attribute must not depend on what safeReturnPath lets through.
  function loginPage(ctx, next, error) {
    const t = LABELS[ctx.lang];
    return layout(ctx, t.signIn, `<h1>${t.signIn}</h1>
${error ? `<p class="error">${t.wrong}</p>` : ''}
<form method="post" action="/login">
<input type="hidden" name="next" value="${escapeHtml(safeReturnPath(next))}">
<label>${t.username} <input name="username" autocomplete="username"></label>
<label>${t.password} <input name="password" type="password" autocomplete="current-password"></label>
<button>${t.signIn}</button>
</form>`);
  }

  return http.createServer(async (req, res) => {
    const html = (status, body, headers = {}) => {
      res.writeHead(status, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers });
      res.end(body);
    };
    const redirect = (location, headers = {}) => {
      res.writeHead(303, { location, 'cache-control': 'no-store', ...headers });
      res.end();
    };
    try {
      const url = new URL(req.url, 'http://wiki.internal');
      const path = url.pathname;
      const cookies = parseCookies(req.headers.cookie);
      const session = cookies.sid && /^[A-Za-z0-9_-]{1,100}$/.test(cookies.sid) ? await store.getSession(cookies.sid) : null;
      const ctx = {
        user: session ? session.username : null,
        lang: LANGUAGES.includes(cookies.lang) ? cookies.lang : 'en',
        here: `${url.pathname}${url.search}`,
      };
      const t = LABELS[ctx.lang];

      if (req.method === 'GET' && path === '/health') {
        res.writeHead(200, { 'content-type': 'application/json' });
        return res.end(JSON.stringify({ ok: true }));
      }

      if (req.method === 'GET' && path === '/') {
        const pages = (await store.listPages()).slice(0, 10);
        const items = pages.map((p) => `<li><a href="${escapeHtml(pageAddress(p.name))}">${escapeHtml(p.name)}</a></li>`).join('');
        return html(200, layout(ctx, 'Team wiki', `<h1>Team wiki</h1><p>${t.welcome}</p><h2>${t.recent}</h2><ul>${items}</ul>`));
      }

      if (req.method === 'GET' && path === '/search') {
        const q = (url.searchParams.get('q') ?? '').toLowerCase();
        const tag = url.searchParams.get('tag');
        const found = (await store.listPages()).filter((p) => (p.name.toLowerCase().includes(q) || p.text.toLowerCase().includes(q)) && (!tag || p.text.includes(`#${tag}`)));
        const items = found.map((p) => `<li><a href="${escapeHtml(pageAddress(p.name))}">${escapeHtml(p.name)}</a></li>`).join('');
        return html(200, layout(ctx, t.results, `<h1>${t.results}</h1><p>${escapeHtml(url.searchParams.get('q') ?? '')}</p><ul>${items}</ul>`));
      }

      const pageMatch = /^\/pages\/([^/]+)(\/edit)?$/.exec(path);
      if (pageMatch) {
        let name;
        try {
          name = decodeURIComponent(pageMatch[1]);
        } catch {
          name = null;
        }
        if (!validName(name)) return html(404, layout(ctx, t.noPage, `<h1>${t.noPage}</h1>`));
        const editing = Boolean(pageMatch[2]);

        if (req.method === 'GET' && !editing) {
          const page = await store.getPage(name);
          if (!page) return html(404, layout(ctx, t.noPage, `<h1>${t.noPage}</h1>`));
          const edit = ctx.user ? `<p><a href="${escapeHtml(`${pageAddress(name)}/edit`)}">${t.edit}</a></p>` : '';
          return html(200, layout(ctx, name, `<h1>${escapeHtml(name)}</h1>${edit}<div class="text">${escapeHtml(page.text).replace(/\n/g, '<br>')}</div>`));
        }
        if (req.method === 'GET' && editing) {
          if (!ctx.user) return redirect(loginAddress(ctx.here));
          const page = await store.getPage(name);
          return html(200, layout(ctx, name, `<h1>${t.edit}: ${escapeHtml(name)}</h1>
<form method="post" action="${escapeHtml(pageAddress(name))}"><textarea name="text" rows="20" cols="80">${escapeHtml(page ? page.text : '')}</textarea><button>${t.save}</button></form>`));
        }
        if (req.method === 'POST' && !editing) {
          if (!ctx.user) return redirect(loginAddress(`${pageAddress(name)}/edit`));
          const form = await readForm(req);
          const text = form.get('text');
          if (text === null || text.length > MAX_TEXT) return html(400, layout(ctx, name, '<h1>The text is missing or too long.</h1>'));
          await store.putPage({ name, text, updatedAt: clock.now(), updatedBy: ctx.user });
          return redirect(pageAddress(name));
        }
      }

      if (req.method === 'GET' && path === '/login') {
        return html(200, loginPage(ctx, url.searchParams.get('next')));
      }

      if (req.method === 'POST' && path === '/login') {
        const form = await readForm(req);
        const next = form.get('next');
        const username = await users.verify(form.get('username') ?? '', form.get('password') ?? '');
        if (!username) {
          logger.info('sign-in failed', { username: form.get('username') });
          return html(401, loginPage(ctx, next, true));
        }
        const id = crypto.randomBytes(24).toString('base64url');
        await store.insertSession({ id, username, createdAt: clock.now() });
        return redirect(safeReturnPath(next), { 'set-cookie': `sid=${id}; HttpOnly; SameSite=Lax; Path=/` });
      }

      if (req.method === 'POST' && path === '/logout') {
        const form = await readForm(req);
        if (session) await store.removeSession(session.id);
        return redirect(safeReturnPath(form.get('next')), { 'set-cookie': 'sid=; HttpOnly; SameSite=Lax; Path=/; Max-Age=0' });
      }

      if (req.method === 'POST' && path === '/language') {
        const form = await readForm(req);
        const lang = form.get('lang');
        const headers = LANGUAGES.includes(lang) ? { 'set-cookie': `lang=${lang}; Path=/; Max-Age=31536000; SameSite=Lax` } : {};
        return redirect(safeReturnPath(form.get('next')), headers);
      }

      return html(404, layout(ctx, t.noPage, `<h1>${t.noPage}</h1>`));
    } catch (error) {
      if (error instanceof FormTooLarge) {
        if (!res.headersSent) html(413, '<!doctype html><title>Too large</title><h1>The form is too large.</h1>');
        return;
      }
      logger.error('request failed', { method: req.method, path: req.url, error: String(error) });
      if (!res.headersSent) {
        res.writeHead(500, { 'content-type': 'text/html; charset=utf-8' });
        return res.end('<!doctype html><title>Error</title><h1>Something went wrong.</h1>');
      }
      res.destroy();
    }
  });
}

module.exports = { createServer, readForm, escapeHtml };
