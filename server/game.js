// ShopStreet game simulation. One Room = one private street.
// The server is the "referee": it moves NPCs and workers, handles sales and
// money, and sends a snapshot of the street to every player 10 times a second.
const C = require('../shared/config');

const RECONNECT_GRACE_MS = 2 * 60 * 1000; // keep a player's shops if they refresh / drop briefly
const TREND_EVERY_MS = 150 * 1000;

const rand = (a, b) => a + Math.random() * (b - a);
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];
const dist = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const NPC_LOOKS = ['#f4a261', '#e76f51', '#2a9d8f', '#8ecae6', '#cdb4db', '#ffafcc', '#90be6d', '#f9c74f', '#b5838d', '#6d6875'];

function weightedPick(items, weightFn) {
  let total = 0;
  for (const it of items) total += weightFn(it);
  if (total <= 0) return null;
  let r = Math.random() * total;
  for (const it of items) { r -= weightFn(it); if (r <= 0) return it; }
  return items[items.length - 1];
}

class Room {
  constructor(code, io) {
    this.code = code;
    this.io = io;
    this.players = new Map();     // playerId -> player
    this.stores = new Array(C.MAX_STORES).fill(null);
    this.npcs = [];
    this.workers = [];
    this.nextId = 1;
    this.spawnAcc = 0;
    this.autoOrderAcc = 0;
    this.trend = { cat: pick(Object.keys(C.CATEGORIES)), until: Date.now() + TREND_EVERY_MS };
    this.emptySince = null;
    this.rush = { until: 0, next: Date.now() + rand(180, 300) * 1000 };
    this.badgeAcc = 0;
  }

  // ---------- players ----------
  addPlayer(socket, { name, color, key }) {
    // Reconnecting with the same key restores the player (within the grace period)
    for (const p of this.players.values()) {
      const stale = !p.connected || !this.io.sockets.sockets.get(p.socketId);
      if (p.key === key && stale) {
        p.socketId = socket.id; p.connected = true; p.leftAt = null; p.name = name; p.color = color;
        return p;
      }
    }
    if ([...this.players.values()].length >= C.MAX_PLAYERS) return null;
    const p = {
      id: 'p' + this.nextId++, key, socketId: socket.id, name, color,
      x: rand(C.MARGIN + 100, C.WORLD_W - C.MARGIN - 100), y: rand(455, 470),
      money: C.START_MONEY, xp: 0, level: 1,
      stores: [], chat: null, connected: true, leftAt: null,
      lastMove: Date.now(),
      stats: { sold: 0, earned: 0, wishes: 0, vips: 0, rungup: 0, helped: 0, hired: 0, decor: 0 },
      badges: [], outfits: [], hat: null, pet: null,
    };
    this.players.set(p.id, p);
    return p;
  }

  playerBySocket(socketId) {
    for (const p of this.players.values()) if (p.socketId === socketId && p.connected) return p;
    return null;
  }

  disconnect(socketId) {
    const p = this.playerBySocket(socketId);
    if (p) { p.connected = false; p.leftAt = Date.now(); }
  }

  removePlayer(p) {
    for (const lot of [...p.stores]) this.closeStore(lot);
    this.players.delete(p.id);
  }

  toast(p, text, kind = 'info') {
    if (p && p.connected) this.io.to(p.socketId).emit('toast', { text, kind });
  }
  fx(x, y, text, color = '#2ecc71') {
    this.io.to(this.code).emit('fx', { x, y, text, color });
  }

  addXp(p, amount) {
    if (!p) return;
    p.xp += amount;
    while (p.xp >= C.xpForLevel(p.level)) {
      p.xp -= C.xpForLevel(p.level);
      p.level++;
      const unlocked = C.PRODUCTS.filter((x) => x.level === p.level).map((x) => x.icon + ' ' + x.name);
      if (p.connected) this.io.to(p.socketId).emit('levelup', { level: p.level, unlocked });
      this.fx(p.x, p.y - 30, 'LEVEL ' + p.level + '!', '#ffd700');
    }
  }

  // ---------- stores ----------
  createStore(lot, owner) {
    const s = {
      lot, ownerId: owner.id, name: owner.name + "'s Shop", tier: 0, rating: 3,
      shelves: [], stock: {}, autoOrder: false, cashiers: 0, stockers: 0,
      queue: [], checkout: null, sales: 0, customersInside: 0,
      decor: [], floor: 0, training: 0,
    };
    this.stores[lot] = s;
    this.applyTier(s);
    owner.stores.push(lot);
    return s;
  }

  applyTier(s) {
    s.layout = C.storeLayout(s.lot, s.tier);
    while (s.shelves.length < C.TIERS[s.tier].shelves) s.shelves.push({ p: null, q: 0 });
  }

  closeStore(lot) {
    const s = this.stores[lot];
    if (!s) return;
    this.stores[lot] = null;
    this.workers = this.workers.filter((w) => w.lot !== lot);
    for (const n of this.npcs) if (n.lot === lot) this.npcLeave(n, null, true);
    const owner = this.players.get(s.ownerId);
    if (owner) owner.stores = owner.stores.filter((l) => l !== lot);
  }

  ownedStore(p, lot) {
    const s = this.stores[lot];
    return s && s.ownerId === p.id ? s : null;
  }

  storeAt(x, y) {
    for (const s of this.stores) {
      if (!s) continue;
      const r = s.layout.rect;
      if (x >= r.x - 10 && x <= r.x + r.w + 10 && y >= r.y - 10 && y <= r.y + r.h + 10) return s;
    }
    return null;
  }

  appeal(s) {
    const tierBonus = 1 + s.tier * 0.7;
    const stocked = s.shelves.filter((sh) => sh.q > 0).length / s.shelves.length;
    const trending = s.shelves.some((sh) => sh.p && sh.q > 0 && C.productById[sh.p].cat === this.trend.cat) ? 1.4 : 1;
    const decor = 1 + s.decor.reduce((a, id) => a + C.decorById[id].appeal, 0);
    return tierBonus * (0.25 + stocked) * (s.rating / 3) * trending * decor;
  }

  // ---------- player actions (all checked here so nobody can cheat) ----------
  handle(p, type, d) {
    if (!p) return;
    d = d || {};
    const lot = Number.isInteger(d.lot) ? d.lot : -1;
    switch (type) {
      case 'move': {
        const now = Date.now();
        const dt = Math.min(0.5, (now - p.lastMove) / 1000);
        p.lastMove = now;
        let nx = Number(d.x), ny = Number(d.y);
        if (!isFinite(nx) || !isFinite(ny)) return;
        const max = C.PLAYER_SPEED * dt * 1.4 + 12;
        const dd = Math.hypot(nx - p.x, ny - p.y);
        if (dd > max) { nx = p.x + ((nx - p.x) / dd) * max; ny = p.y + ((ny - p.y) / dd) * max; }
        p.x = Math.max(10, Math.min(C.WORLD_W - 10, nx));
        p.y = Math.max(10, Math.min(C.WORLD_H - 10, ny));
        return;
      }
      case 'chat': {
        const text = C.CHAT[d.i];
        if (text) p.chat = { text, until: Date.now() + 4000 };
        return;
      }
      case 'claim': {
        if (lot < 0 || lot >= C.MAX_STORES || this.stores[lot]) return this.toast(p, 'That lot is taken.', 'bad');
        const n = p.stores.length;
        if (n >= C.MAX_STORES_PER_PLAYER) return this.toast(p, 'You already have the max number of stores!', 'bad');
        if (n > 0) {
          const req = C.EXTRA_LOTS[n - 1];
          if (p.level < req.level) return this.toast(p, `Reach level ${req.level} to open another store.`, 'bad');
          if (p.money < req.cost) return this.toast(p, `You need $${req.cost} to buy this lot.`, 'bad');
          p.money -= req.cost;
        }
        this.createStore(lot, p);
        this.toast(p, n === 0 ? 'Your kiosk is open! Order stock and fill your shelves.' : 'New store opened! 🎉', 'good');
        return;
      }
      case 'setShelf': {
        const s = this.ownedStore(p, lot); if (!s) return;
        const sh = s.shelves[d.shelf]; if (!sh) return;
        const prod = C.productById[d.product];
        if (d.product !== null && (!prod || prod.level > p.level)) return;
        if (sh.p && sh.q > 0) s.stock[sh.p] = (s.stock[sh.p] || 0) + sh.q; // old items go back to the stockroom
        sh.p = d.product; sh.q = 0;
        return;
      }
      case 'fill': {
        // Players fill shelves by hand. Works in your own store or to help a friend.
        const s = this.stores[lot]; if (!s) return;
        const sh = s.shelves[d.shelf]; if (!sh || !sh.p) return;
        if (dist(p, s.layout.shelves[d.shelf]) > 70) return this.toast(p, 'Walk closer to the shelf.', 'bad');
        const have = s.stock[sh.p] || 0;
        if (have <= 0) return this.toast(p, 'Stockroom is out of that item. Order more!', 'bad');
        const n = Math.min(have, C.SHELF_CAP - sh.q);
        if (n <= 0) return this.toast(p, 'Shelf is already full.');
        sh.q += n; s.stock[sh.p] = have - n;
        this.addXp(p, n * 2);
        const owner = this.players.get(s.ownerId);
        if (owner !== p) { this.addXp(owner, n); p.stats.helped++; }
        this.fx(s.layout.shelves[d.shelf].x, s.layout.shelves[d.shelf].y - 20, '+' + n + ' stocked', '#7dd6ff');
        return;
      }
      case 'order': {
        const s = this.ownedStore(p, lot); if (!s) return;
        const prod = C.productById[d.product];
        const packs = Math.max(1, Math.min(10, d.packs | 0));
        if (!prod || prod.level > p.level) return;
        const cost = prod.cost * C.PACK_SIZE * packs;
        if (p.money < cost) return this.toast(p, `Not enough money ($${cost} needed).`, 'bad');
        p.money -= cost;
        s.stock[prod.id] = (s.stock[prod.id] || 0) + C.PACK_SIZE * packs;
        this.toast(p, `📦 ${C.PACK_SIZE * packs} ${prod.name} delivered to the stockroom.`, 'good');
        return;
      }
      case 'hire': {
        const s = this.ownedStore(p, lot); if (!s) return;
        const W = C.WORKERS[d.kind]; if (!W) return;
        if (p.level < W.level) return this.toast(p, `Reach level ${W.level} to hire a ${W.name}.`, 'bad');
        const count = d.kind === 'cashier' ? s.cashiers : s.stockers;
        const max = d.kind === 'cashier' ? W.max : s.tier + 1;
        if (count >= max) return this.toast(p, d.kind === 'cashier' ? 'You already have a cashier.' : 'Upgrade your store to hire more stockers.', 'bad');
        if (p.money < W.cost) return this.toast(p, `You need $${W.cost}.`, 'bad');
        p.money -= W.cost;
        if (d.kind === 'cashier') s.cashiers++; else s.stockers++;
        p.stats.hired++;
        const spot = s.layout.door;
        this.workers.push({ id: 'w' + this.nextId++, lot, kind: d.kind, x: spot.x, y: spot.y, state: 'idle', shelf: -1, carry: null, t: 0 });
        this.toast(p, `${W.icon} ${W.name} hired!`, 'good');
        return;
      }
      case 'upgrade': {
        const s = this.ownedStore(p, lot); if (!s) return;
        const next = C.TIERS[s.tier + 1];
        if (!next) return this.toast(p, 'Your store is already the biggest size!');
        if (p.level < next.level) return this.toast(p, `Reach level ${next.level} to upgrade.`, 'bad');
        if (p.money < next.cost) return this.toast(p, `You need $${next.cost}.`, 'bad');
        p.money -= next.cost;
        s.tier++;
        this.applyTier(s);
        this.addXp(p, Math.floor(next.cost / 10));
        this.toast(p, `🏬 Upgraded to ${next.name}!`, 'good');
        this.fx(s.layout.door.x, s.layout.door.y - 40, next.name + '!', '#ffd700');
        return;
      }
      case 'autoOrder': {
        const s = this.ownedStore(p, lot); if (!s) return;
        if (p.level < C.AUTO_ORDER_LEVEL) return this.toast(p, `Auto-order unlocks at level ${C.AUTO_ORDER_LEVEL}.`, 'bad');
        s.autoOrder = !s.autoOrder;
        return;
      }
      case 'decor': {
        const s = this.ownedStore(p, lot); if (!s) return;
        const D = C.decorById[d.id]; if (!D || s.decor.includes(D.id)) return;
        if (p.level < D.level) return this.toast(p, `Reach level ${D.level} for the ${D.name}.`, 'bad');
        if (p.money < D.cost) return this.toast(p, `You need $${D.cost}.`, 'bad');
        p.money -= D.cost;
        s.decor.push(D.id);
        p.stats.decor++;
        this.toast(p, `${D.icon} ${D.name} added! Your store looks amazing.`, 'good');
        return;
      }
      case 'floor': {
        const s = this.ownedStore(p, lot); if (!s) return;
        if (Number.isInteger(d.i) && d.i >= 0 && d.i < C.FLOORS.length) s.floor = d.i;
        return;
      }
      case 'train': {
        const s = this.ownedStore(p, lot); if (!s) return;
        const T = C.TRAINING[s.training];
        if (!T) return this.toast(p, 'Your team is fully trained!');
        if (p.level < T.level) return this.toast(p, `Reach level ${T.level} for more training.`, 'bad');
        if (p.money < T.cost) return this.toast(p, `You need $${T.cost}.`, 'bad');
        p.money -= T.cost;
        s.training++;
        this.toast(p, '🎓 Workers trained! They work faster now.', 'good');
        return;
      }
      case 'buyOutfit': {
        const O = C.outfitById[d.id]; if (!O || p.outfits.includes(O.id)) return;
        if (p.level < O.level) return this.toast(p, `Reach level ${O.level} for the ${O.name}.`, 'bad');
        if (p.money < O.cost) return this.toast(p, `You need $${O.cost}.`, 'bad');
        p.money -= O.cost;
        p.outfits.push(O.id);
        p[O.slot] = O.id;
        this.toast(p, `${O.icon} You got the ${O.name}!`, 'good');
        return;
      }
      case 'wear': {
        if (d.slot !== 'hat' && d.slot !== 'pet') return;
        if (d.id === null) { p[d.slot] = null; return; }
        const O = C.outfitById[d.id];
        if (O && O.slot === d.slot && p.outfits.includes(O.id)) p[d.slot] = O.id;
        return;
      }
      case 'rename': {
        const s = this.ownedStore(p, lot); if (!s) return;
        const name = String(d.name || '').replace(/[^\w '!&.-]/g, '').trim().slice(0, 20);
        if (name) s.name = name;
        return;
      }
    }
  }

  // ---------- NPC customers ----------
  spawnNpc() {
    const open = this.stores.filter((s) => s && s.customersInside < 3 + s.tier * 3);
    let target = null;
    if (open.length && Math.random() < 0.85) target = weightedPick(open, (s) => this.appeal(s));
    const fromLeft = Math.random() < 0.5;
    const north = target ? C.lotRect(target.lot).north : Math.random() < 0.5;
    const vip = Math.random() < 0.05;
    const n = {
      id: 'n' + this.nextId++,
      // shoppers heading to a store start a short walk away so they arrive quickly
      x: target ? Math.max(-20, Math.min(C.WORLD_W + 20, C.lotRect(target.lot).x + C.LOT_W / 2 + (fromLeft ? -1 : 1) * rand(350, 750)))
        : fromLeft ? -20 : C.WORLD_W + 20,
      y: C.SIDEWALK_Y[north ? 'north' : 'south'] + rand(-12, 12),
      lane: north ? 'north' : 'south',
      exitX: fromLeft ? C.WORLD_W + 30 : -30,
      lot: target ? target.lot : -1,
      state: target ? 'approach' : 'wander',
      vip, look: pick(NPC_LOOKS), speed: C.NPC_SPEED * rand(0.85, 1.15),
      basket: [], visits: vip ? 3 : 1 + Math.floor(Math.random() * 2),
      shelf: -1, t: 0, patience: vip ? 22 : 32, mood: null, moodUntil: 0, wish: null,
    };
    if (target) {
      target.customersInside++;
      // Half of shoppers want something specific (shown in a thought bubble)
      if (Math.random() < 0.5) {
        const owner = this.players.get(target.ownerId);
        const lvl = owner ? owner.level : 1;
        const options = C.PRODUCTS.filter((p) => p.level <= lvl);
        const w = weightedPick(options, (p) => (p.cat === this.trend.cat ? 3 : 1));
        if (w) n.wish = w.id;
      }
    }
    this.npcs.push(n);
  }

  setMood(n, emoji) { n.mood = emoji; n.moodUntil = Date.now() + 2500; }

  npcLeave(n, mood, storeGone) {
    const s = this.stores[n.lot];
    if (s && !storeGone) {
      s.queue = s.queue.filter((id) => id !== n.id);
      if (s.checkout && s.checkout.npc === n.id) s.checkout = null;
    }
    if (s) s.customersInside = Math.max(0, s.customersInside - 1);
    if (mood) this.setMood(n, mood);
    n.state = storeGone ? 'exit' : 'leaving';
    if (storeGone) n.lot = -1;
  }

  moveToward(e, tx, ty, speed, dt) {
    const dx = tx - e.x, dy = ty - e.y;
    const d = Math.hypot(dx, dy);
    const step = speed * dt;
    if (d <= step) { e.x = tx; e.y = ty; return true; }
    e.x += (dx / d) * step; e.y += (dy / d) * step;
    return false;
  }

  standSpot(s, i) {
    // customers stand on the door side of a shelf
    const sh = s.layout.shelves[i];
    return { x: sh.x, y: sh.y - s.layout.dir * 20 };
  }

  chooseShelf(n, s) {
    const idx = s.shelves.map((_, i) => i);
    if (n.wish) {
      const w = idx.find((i) => s.shelves[i].p === n.wish && s.shelves[i].q > 0);
      if (w !== undefined) return w;
    }
    const stocked = idx.filter((i) => s.shelves[i].q > 0);
    if (stocked.length) return weightedPick(stocked, (i) => (C.productById[s.shelves[i].p].cat === this.trend.cat ? 2.5 : 1));
    const assigned = idx.filter((i) => s.shelves[i].p);
    return assigned.length ? pick(assigned) : pick(idx);
  }

  updateNpc(n, dt) {
    const s = n.lot >= 0 ? this.stores[n.lot] : null;
    if (n.lot >= 0 && !s && n.state !== 'exit') { n.lot = -1; n.state = 'exit'; }
    const L = s && s.layout;
    switch (n.state) {
      case 'wander':
      case 'exit':
        if (n.state === 'exit' && Math.abs(n.y - C.SIDEWALK_Y[n.lane]) > 4) {
          this.moveToward(n, n.x, C.SIDEWALK_Y[n.lane], n.speed, dt);
        } else if (this.moveToward(n, n.exitX, n.y, n.speed, dt)) n.dead = true;
        return;
      case 'approach':
        if (this.moveToward(n, L.outside.x, n.y, n.speed, dt)) n.state = 'enter';
        return;
      case 'enter':
        if (this.moveToward(n, L.door.x, L.door.y, n.speed, dt)) {
          n.shelf = this.chooseShelf(n, s);
          n.state = 'toShelf';
        }
        return;
      case 'toShelf': {
        if (n.shelf >= s.shelves.length) n.shelf = 0;
        const spot = this.standSpot(s, n.shelf);
        if (this.moveToward(n, spot.x, spot.y, n.speed, dt)) { n.state = 'browse'; n.t = rand(1, 2); }
        return;
      }
      case 'browse': {
        n.t -= dt;
        if (n.t > 0) return;
        const sh = s.shelves[n.shelf];
        n.visits--;
        if (sh && sh.p && sh.q > 0) {
          const want = n.vip ? 2 + Math.floor(Math.random() * 3) : 1 + (Math.random() < 0.35 ? 1 : 0);
          const take = Math.min(sh.q, want);
          sh.q -= take;
          const existing = n.basket.find((b) => b.p === sh.p);
          if (existing) existing.qty += take; else n.basket.push({ p: sh.p, qty: take });
          if (sh.p === n.wish) { n.gotWish = true; this.setMood(n, '😍'); }
        } else {
          this.setMood(n, '😞');
          s.rating = Math.max(1, s.rating - 0.06);
        }
        if (n.visits > 0) { n.shelf = this.chooseShelf(n, s); n.state = 'toShelf'; return; }
        if (n.basket.length) { s.queue.push(n.id); n.state = 'queue'; n.t = 0; }
        else this.npcLeave(n, '😠');
        return;
      }
      case 'queue': {
        const i = s.queue.indexOf(n.id);
        if (i < 0) { this.npcLeave(n, null); return; }
        const spot = L.queueSpot(i);
        this.moveToward(n, spot.x, spot.y, n.speed, dt);
        n.patience -= dt;
        if (n.patience <= 0 && !(s.checkout && s.checkout.npc === n.id)) {
          for (const b of n.basket) s.stock[b.p] = (s.stock[b.p] || 0) + b.qty; // put items back
          n.basket = [];
          s.rating = Math.max(1, s.rating - 0.2);
          this.npcLeave(n, '😠');
          this.fx(n.x, n.y - 25, 'Too slow!', '#ff6b6b');
        }
        return;
      }
      case 'leaving':
        if (this.moveToward(n, L ? L.door.x : n.x, L ? L.door.y : n.y, n.speed, dt)) {
          n.state = 'out';
        }
        return;
      case 'out':
        if (this.moveToward(n, n.x, C.SIDEWALK_Y[n.lane], n.speed, dt)) { n.state = 'exit'; n.lot = -1; }
        return;
    }
  }

  // ---------- checkout ----------
  updateRegister(s, dt) {
    if (!s.queue.length) { s.checkout = null; return; }
    const front = this.npcs.find((n) => n.id === s.queue[0]);
    if (!front) { s.queue.shift(); return; }
    if (dist(front, s.layout.queueSpot(0)) > 6) return; // still walking up
    // Who is ringing up? A cashier, or any player standing at the register.
    let helper = null, speed = 0;
    if (s.cashiers > 0) speed = 1 / (s.training ? C.TRAINING[s.training - 1].checkout : C.BASE_CHECKOUT);
    for (const p of this.players.values()) {
      if (p.connected && dist(p, s.layout.cashierSpot) < 50) { helper = p; speed = Math.max(speed, 1 / C.PLAYER_CHECKOUT); }
    }
    if (!speed) return;
    if (!s.checkout || s.checkout.npc !== front.id) s.checkout = { npc: front.id, t: 0 };
    s.checkout.t += dt * speed;
    if (s.checkout.t < 1) return;

    // Sale complete!
    let total = 0, items = 0;
    for (const b of front.basket) { total += C.productById[b.p].price * b.qty; items += b.qty; }
    if (front.vip) total = Math.round(total * 1.5);
    let tip = 0;
    if (front.gotWish) tip = Math.round(3 + C.productById[front.wish].price * 0.5);
    const owner = this.players.get(s.ownerId);
    if (owner) {
      owner.money += total + tip; this.addXp(owner, total + tip);
      owner.stats.sold += items; owner.stats.earned += total + tip;
      if (front.gotWish) owner.stats.wishes++;
      if (front.vip) owner.stats.vips++;
    }
    if (helper) helper.stats.rungup++;
    if (helper && helper !== owner) { this.addXp(helper, Math.ceil(total / 4)); helper.stats.helped++; }
    s.sales += items;
    s.rating = Math.min(5, s.rating + (front.gotWish ? 0.08 : 0.04));
    this.io.to(this.code).emit('fx', { x: s.layout.register.x, y: s.layout.register.y - 18, text: '+$' + (total + tip) + (tip ? ' (tip!)' : ''),
      color: front.vip ? '#ffd700' : '#2ecc71', sale: s.ownerId });
    front.basket = [];
    s.queue.shift();
    s.checkout = null;
    this.npcLeave(front, front.vip ? '🤩' : '😊');
  }

  // ---------- workers ----------
  updateWorker(w, dt) {
    const s = this.stores[w.lot];
    if (!s) { w.dead = true; return; }
    const L = s.layout;
    const speed = s.training ? C.TRAINING[s.training - 1].stockSpeed : C.BASE_STOCK_SPEED;
    if (w.kind === 'cashier') { this.moveToward(w, L.cashierSpot.x, L.cashierSpot.y, speed, dt); return; }

    switch (w.state) {
      case 'idle': {
        // find a shelf that needs refilling and that no other stocker is handling
        const busy = new Set(this.workers.filter((o) => o !== w && o.lot === w.lot && o.shelf >= 0).map((o) => o.shelf));
        const i = s.shelves.findIndex((sh, k) => sh.p && sh.q <= C.SHELF_CAP - 3 && (s.stock[sh.p] || 0) > 0 && !busy.has(k));
        if (i >= 0) { w.shelf = i; w.state = 'toStock'; }
        else this.moveToward(w, L.idleSpot.x, L.idleSpot.y, speed * 0.6, dt);
        return;
      }
      case 'toStock':
        if (this.moveToward(w, L.stockroom.x, L.stockroom.y, speed, dt)) {
          const sh = s.shelves[w.shelf];
          if (!sh || !sh.p) { w.state = 'idle'; w.shelf = -1; return; }
          const n = Math.min(s.stock[sh.p] || 0, C.SHELF_CAP - sh.q);
          if (n <= 0) { w.state = 'idle'; w.shelf = -1; return; }
          s.stock[sh.p] -= n;
          w.carry = { p: sh.p, n };
          w.state = 'toShelf';
        }
        return;
      case 'toShelf': {
        const sh = s.shelves[w.shelf];
        const target = L.shelves[w.shelf] ? { x: L.shelves[w.shelf].x, y: L.shelves[w.shelf].y + L.dir * 20 } : L.stockroom;
        if (this.moveToward(w, target.x, target.y, speed, dt)) {
          if (sh && sh.p === w.carry.p) {
            const n = Math.min(w.carry.n, C.SHELF_CAP - sh.q);
            sh.q += n;
            w.carry.n -= n;
            this.addXp(this.players.get(s.ownerId), n);
          }
          if (w.carry.n > 0) s.stock[w.carry.p] = (s.stock[w.carry.p] || 0) + w.carry.n;
          w.carry = null; w.shelf = -1; w.state = 'idle';
        }
        return;
      }
    }
  }

  checkBadges() {
    for (const p of this.players.values()) {
      const vals = { ...p.stats, level: p.level, stores: p.stores.length };
      for (const b of C.BADGES) {
        if (p.badges.includes(b.id) || (vals[b.stat] || 0) < b.goal) continue;
        p.badges.push(b.id);
        p.money += b.reward;
        if (p.connected) this.io.to(p.socketId).emit('badge', { id: b.id });
      }
    }
  }

  autoOrder() {
    for (const s of this.stores) {
      if (!s || !s.autoOrder) continue;
      const owner = this.players.get(s.ownerId);
      if (!owner) continue;
      const wanted = new Set(s.shelves.filter((sh) => sh.p).map((sh) => sh.p));
      for (const id of wanted) {
        const prod = C.productById[id];
        const cost = prod.cost * C.PACK_SIZE;
        if ((s.stock[id] || 0) < 5 && owner.money >= cost) {
          owner.money -= cost;
          s.stock[id] = (s.stock[id] || 0) + C.PACK_SIZE;
        }
      }
    }
  }

  // ---------- main loop ----------
  tick(dt) {
    const now = Date.now();

    for (const p of [...this.players.values()]) {
      if (!p.connected && now - p.leftAt > RECONNECT_GRACE_MS) this.removePlayer(p);
      if (p.chat && p.chat.until < now) p.chat = null;
    }

    if (now > this.trend.until) {
      const cats = Object.keys(C.CATEGORIES).filter((c) => c !== this.trend.cat);
      this.trend = { cat: pick(cats), until: now + TREND_EVERY_MS };
      this.io.to(this.code).emit('toast', { text: `🔥 ${C.CATEGORIES[this.trend.cat].name} are trending! Shoppers want them more.`, kind: 'trend' });
    }

    // More (and better) stores bring more shoppers to the street
    const stores = this.stores.filter(Boolean);
    const appealSum = stores.reduce((a, s) => a + this.appeal(s), 0);
    if (now > this.rush.next) {
      this.rush = { until: now + 45000, next: now + rand(240, 420) * 1000 };
      this.io.to(this.code).emit('toast', { text: '🚌 RUSH HOUR! Tons of shoppers are coming for 45 seconds!', kind: 'trend' });
    }
    const rushing = now < this.rush.until;
    const perSecond = (0.15 + 0.2 * appealSum) * (rushing ? 2.5 : 1);
    this.spawnAcc += perSecond * dt;
    while (this.spawnAcc >= 1) {
      this.spawnAcc -= 1;
      if (this.npcs.length < C.MAX_NPCS) this.spawnNpc();
    }

    for (const n of this.npcs) this.updateNpc(n, dt);
    this.npcs = this.npcs.filter((n) => !n.dead);
    for (const s of stores) this.updateRegister(s, dt);
    for (const w of this.workers) this.updateWorker(w, dt);
    this.workers = this.workers.filter((w) => !w.dead);

    this.autoOrderAcc += dt;
    if (this.autoOrderAcc > 2) { this.autoOrderAcc = 0; this.autoOrder(); }
    this.badgeAcc += dt;
    if (this.badgeAcc > 1) { this.badgeAcc = 0; this.checkBadges(); }

    this.broadcast(now);
  }

  broadcast(now) {
    const snap = {
      trend: this.trend.cat,
      rush: now < this.rush.until ? Math.ceil((this.rush.until - now) / 1000) : 0,
      players: [...this.players.values()].map((p) => ({
        id: p.id, name: p.name, color: p.color, x: Math.round(p.x), y: Math.round(p.y),
        level: p.level, xp: p.xp, money: p.money, stores: p.stores, online: p.connected,
        chat: p.chat ? p.chat.text : null,
        hat: p.hat, pet: p.pet, outfits: p.outfits, badges: p.badges, stats: p.stats,
      })),
      stores: this.stores.filter(Boolean).map((s) => ({
        lot: s.lot, owner: s.ownerId, name: s.name, tier: s.tier, rating: Math.round(s.rating * 10) / 10,
        shelves: s.shelves.map((sh) => [sh.p, sh.q]), stock: s.stock, autoOrder: s.autoOrder,
        cashiers: s.cashiers, stockers: s.stockers, sales: s.sales, queue: s.queue.length,
        checkout: s.checkout ? Math.min(1, s.checkout.t) : 0,
        decor: s.decor, floor: s.floor, training: s.training,
      })),
      npcs: this.npcs.map((n) => [
        n.id, Math.round(n.x), Math.round(n.y), n.look, n.vip ? 1 : 0,
        n.wish && !n.gotWish && n.lot >= 0 && n.state !== 'leaving' && n.state !== 'out' ? C.productById[n.wish].icon : '',
        n.moodUntil > now ? n.mood : '', n.basket.reduce((a, b) => a + b.qty, 0),
      ]),
      workers: this.workers.map((w) => [w.id, w.kind, Math.round(w.x), Math.round(w.y), w.carry ? C.productById[w.carry.p].icon : '']),
    };
    this.io.to(this.code).emit('state', snap);
  }

  isAbandoned(now) {
    const anyone = [...this.players.values()].some((p) => p.connected);
    if (anyone) { this.emptySince = null; return false; }
    if (!this.emptySince) this.emptySince = now;
    return now - this.emptySince > RECONNECT_GRACE_MS + 30000;
  }
}

module.exports = { Room };
