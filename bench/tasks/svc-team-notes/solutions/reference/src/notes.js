'use strict';
const { HttpError } = require('./http.js');
const { normalizeEmail } = require('./accounts.js');

const MAX_TITLE = 200;
const MAX_BODY = 20000;
const DEFAULT_PAGE_SIZE = 20;
const MAX_PAGE_SIZE = 100;
const ROLES = new Set(['reader', 'editor']);

// Permissions, as in the table of docs/spec.md. Nothing is allowed across workspaces, whatever the shares say.
const shareOf = (note, user) => note.shares.find((share) => share.userId === user.id);
const sameWorkspace = (note, user) => note.workspaceId === user.workspaceId;
const isAuthor = (note, user) => sameWorkspace(note, user) && note.authorId === user.id;
const can = {
  read: (note, user) => sameWorkspace(note, user) && (note.authorId === user.id || user.role === 'admin' || Boolean(shareOf(note, user))),
  edit: (note, user) => isAuthor(note, user) || (sameWorkspace(note, user) && shareOf(note, user)?.role === 'editor'),
  delete: (note, user) => isAuthor(note, user) || (sameWorkspace(note, user) && user.role === 'admin'),
  share: isAuthor,
};

const iso = (ms) => new Date(ms).toISOString();
const view = (note) => ({
  id: note.id,
  title: note.title,
  body: note.body,
  authorId: note.authorId,
  workspaceId: note.workspaceId,
  createdAt: iso(note.createdAt),
  updatedAt: iso(note.updatedAt),
});

function title(value) {
  const text = typeof value === 'string' ? value.trim() : '';
  if (text.length < 1 || text.length > MAX_TITLE) throw new HttpError(400, `title must have 1 to ${MAX_TITLE} characters`);
  return text;
}

function body(value) {
  if (typeof value !== 'string' || value.length > MAX_BODY) throw new HttpError(400, `body must be text of at most ${MAX_BODY} characters`);
  return value;
}

function positiveInt(raw, fallback, name) {
  if (raw === null) return fallback;
  if (!/^[1-9][0-9]{0,8}$/.test(raw)) throw new HttpError(400, `${name} must be a positive integer`);
  return Number(raw);
}

function createNotes({ store, clock }) {
  // The note, when the user may read it; otherwise 404 exactly as for a note that does not exist.
  function readable(user, id) {
    const note = store.get('notes', id);
    if (!note || !can.read(note, user)) throw new HttpError(404, 'note not found');
    return note;
  }
  function allowed(action, note, user) {
    if (!can[action](note, user)) throw new HttpError(403, `you may not ${action} this note`);
  }

  return {
    create(user, input) {
      const now = clock.now();
      const note = {
        title: title(input.title),
        body: input.body === undefined ? '' : body(input.body),
        authorId: user.id,
        workspaceId: user.workspaceId,
        shares: [],
        createdAt: now,
        updatedAt: now,
      };
      return { note: view(store.insert('notes', note)) };
    },

    list(user, query) {
      const page = positiveInt(query.get('page'), 1, 'page');
      const pageSize = Math.min(positiveInt(query.get('pageSize'), DEFAULT_PAGE_SIZE, 'pageSize'), MAX_PAGE_SIZE);
      const visible = store
        .find('notes', (note) => sameWorkspace(note, user) && can.read(note, user))
        .sort((a, b) => b.createdAt - a.createdAt || (a.id < b.id ? 1 : -1));
      const start = (page - 1) * pageSize;
      return { notes: visible.slice(start, start + pageSize).map(view), page, pageSize, total: visible.length };
    },

    get(user, id) {
      return { note: view(readable(user, id)) };
    },

    update(user, id, input) {
      const note = readable(user, id);
      allowed('edit', note, user);
      // Only the two editable fields are taken from the request; author, workspace and timestamps are not.
      const changes = {};
      if (input.title !== undefined) changes.title = title(input.title);
      if (input.body !== undefined) changes.body = body(input.body);
      if (!Object.keys(changes).length) throw new HttpError(400, 'nothing to change: give a title, a body or both');
      changes.updatedAt = clock.now();
      return { note: view(store.update('notes', note.id, changes)) };
    },

    remove(user, id) {
      const note = readable(user, id);
      allowed('delete', note, user);
      store.remove('notes', note.id);
    },

    share(user, id, input) {
      const note = readable(user, id);
      allowed('share', note, user);
      if (!ROLES.has(input.role)) throw new HttpError(400, 'role must be "reader" or "editor"');
      const email = typeof input.email === 'string' ? normalizeEmail(input.email) : '';
      const member = store.findOne('users', (u) => u.email === email && u.workspaceId === user.workspaceId && u.id !== user.id);
      if (!member) throw new HttpError(400, 'no other member of your workspace has this address');
      const shares = [...note.shares.filter((share) => share.userId !== member.id), { userId: member.id, role: input.role }];
      store.update('notes', note.id, { shares });
      return {
        shares: shares.map((share) => ({ userId: share.userId, email: store.get('users', share.userId)?.email ?? null, role: share.role })),
      };
    },
  };
}

module.exports = { createNotes };
