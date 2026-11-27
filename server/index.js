// ShopStreet web server: serves the game page and runs every private street.
const path = require('path');
const http = require('http');
const express = require('express');
const { Server } = require('socket.io');
const C = require('../shared/config');
const { Room } = require('./game');

const app = express();
app.use(express.static(path.join(__dirname, '..', 'public')));
app.use('/shared', express.static(path.join(__dirname, '..', 'shared')));
app.get('/health', (_req, res) => res.send('ok'));

const server = http.createServer(app);
const io = new Server(server);
const rooms = new Map(); // street code -> Room

const CODE_LETTERS = 'ABCDEFGHJKLMNPQRSTUVWXYZ'; // no I or O (they look like 1 and 0)
function newCode() {
  let code;
  do { code = Array.from({ length: 4 }, () => CODE_LETTERS[Math.floor(Math.random() * CODE_LETTERS.length)]).join(''); }
  while (rooms.has(code));
  return code;
}
const cleanName = (s) => String(s || '').replace(/[^\w ]/g, '').trim().slice(0, 12) || 'Player';

io.on('connection', (socket) => {
  let room = null;

  socket.on('join', (d, reply) => {
    if (typeof reply !== 'function') return;
    d = d || {};
    let code = String(d.code || '').toUpperCase().replace(/[^A-Z]/g, '').slice(0, 4);
    if (d.create) {
      code = newCode();
      rooms.set(code, new Room(code, io));
    }
    const r = rooms.get(code);
    if (!r) return reply({ error: 'No street found with that code. Check the letters!' });
    const color = C.COLORS.includes(d.color) ? d.color : C.COLORS[0];
    const key = String(d.key || socket.id).slice(0, 64);
    const p = r.addPlayer(socket, { name: cleanName(d.name), color, key });
    if (!p) return reply({ error: 'That street is full (12 players max).' });
    room = r;
    socket.join(code);
    reply({ ok: true, code, id: p.id, x: p.x, y: p.y });
  });

  for (const type of ['move', 'chat', 'claim', 'setShelf', 'fill', 'order', 'hire', 'upgrade', 'autoOrder', 'rename', 'decor', 'floor', 'train', 'buyOutfit', 'wear']) {
    socket.on(type, (d) => { if (room) room.handle(room.playerBySocket(socket.id), type, d); });
  }

  // Testing helper, only on when the server is started with SS_DEV=1 (never on the live site)
  if (process.env.SS_DEV === '1') {
    socket.on('dev', () => {
      const p = room && room.playerBySocket(socket.id);
      if (p) { p.money += 100000; room.addXp(p, C.xpForLevel(p.level)); }
    });
  }

  socket.on('disconnect', () => { if (room) room.disconnect(socket.id); });
});

let last = Date.now();
setInterval(() => {
  const now = Date.now();
  const dt = Math.min(0.25, (now - last) / 1000);
  last = now;
  for (const [code, r] of rooms) {
    if (r.isAbandoned(now)) { rooms.delete(code); continue; }
    try { r.tick(dt); } catch (e) { console.error('tick error in', code, e); }
  }
}, C.TICK_MS);

const PORT = process.env.PORT || 3000;
server.listen(PORT, () => console.log(`ShopStreet running at http://localhost:${PORT}`));
