'use strict';
// Local development server with sample data: node src/dev.js
const { createServer } = require('./server.js');
const { createStore } = require('./store.js');
const { createSessions } = require('./sessions.js');

const store = createStore({
  events: [
    { slug: 'summer-fair', title: 'Summer Fair', date: '2026-07-11', description: 'Stalls, cakes and the tug of war.' },
    { slug: 'quiz-night', title: 'Quiz Night', date: '2026-05-22', description: 'Teams of up to six.' },
  ],
  members: [
    { name: 'Ruth Abbott', email: 'ruth@example.org', phone: '01632 960001', role: 'admin' },
    { name: 'Tom Price', email: 'tom@example.org', phone: '01632 960002', role: 'member' },
  ],
  minutes: [{ slug: '2026-03', title: 'Committee meeting, March 2026', text: 'Present: RA, TP.\nThe roof will be repaired in May.' }],
});
const sessions = createSessions();
const server = createServer({ store, sessions, logger: console });
server.listen(8080, () => {
  console.log('http://localhost:8080');
  console.log(`member cookie: sid=${sessions.issue('tom', 'member')}`);
  console.log(`admin cookie:  sid=${sessions.issue('ruth', 'admin')}`);
});
