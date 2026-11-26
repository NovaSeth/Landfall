'use strict';

const CATALOGUE = [
  { id: 'b-1001', title: 'The Long Way Round', author: 'Ada Whitlock' },
  { id: 'b-1002', title: 'Rivers of the North', author: 'Tomas Berg' },
  { id: 'b-1003', title: 'A Short History of Bridges', author: 'Ada Whitlock' },
  { id: 'b-1004', title: 'Night Trains', author: 'Mira Osei' },
  { id: 'b-1005', title: 'The Garden in Winter', author: 'Lena Fox' },
];

// Sessions, sign-in history, holds and the catalogue, in memory, with the interface of the production database
// client: asynchronous, returns copies.
function createStore({ catalogue = CATALOGUE } = {}) {
  const sessions = new Map();
  const history = new Map(); // card -> [{ at, address }], newest first
  const holds = [];
  const items = new Map(catalogue.map((item) => [item.id, { ...item, available: true }]));
  const copy = (value) => (value === undefined || value === null ? null : structuredClone(value));
  const roundTrip = () => new Promise((resolve) => setImmediate(resolve));

  return {
    async putSession(token, session) { await roundTrip(); sessions.set(token, copy(session)); },
    async getSession(token) { await roundTrip(); return copy(sessions.get(token)); },
    async addSignIn(card, entry) {
      await roundTrip();
      const list = history.get(card) ?? [];
      list.unshift(copy(entry));
      history.set(card, list.slice(0, 100));
    },
    async signIns(card, limit = 20) { await roundTrip(); return copy((history.get(card) ?? []).slice(0, limit)); },
    async searchItems(q) {
      await roundTrip();
      const needle = q.toLowerCase();
      return copy([...items.values()].filter((i) => i.title.toLowerCase().includes(needle) || i.author.toLowerCase().includes(needle)));
    },
    async getItem(id) { await roundTrip(); return copy(items.get(id)); },
    // Adds a hold; resolves to false when the card already holds the item.
    async addHold(hold) {
      await roundTrip();
      if (holds.some((h) => h.card === hold.card && h.itemId === hold.itemId)) return false;
      holds.push(copy(hold));
      return true;
    },
    async listHolds(card) { await roundTrip(); return copy(holds.filter((h) => card === undefined || h.card === card)); },
  };
}

module.exports = { createStore, CATALOGUE };
