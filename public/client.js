// ShopStreet browser client: draws the street, sends your moves and button
// presses to the server, and shows whatever the server says is happening.
(() => {
  const C = window.CONFIG;
  const $ = (id) => document.getElementById(id);
  const canvas = $('game');
  const ctx = canvas.getContext('2d');
  const socket = io();

  const store = {
    get(k) { try { return localStorage.getItem(k); } catch { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch {} },
  };

  let myId = null, streetCode = null;
  let snap = null;                 // latest state from the server
  const shown = new Map();         // id -> {x,y} smoothed positions for drawing
  const fxList = [];
  const me = { x: 0, y: 0, tx: null, ty: null };
  const keys = {};
  let color = store.get('ss_color') || C.COLORS[0];
  // Each browser tab is its own player (so you can test with two tabs). The key
  // survives a page refresh, which lets you get your shops back after reloading.
  let key = null;
  try { key = sessionStorage.getItem('ss_key'); } catch {}
  if (!key) { key = Math.random().toString(36).slice(2) + Date.now().toString(36); try { sessionStorage.setItem('ss_key', key); } catch {} }

  // ---------- sound effects (made with code, no files needed) ----------
  let muted = store.get('ss_mute') === '1';
  let actx = null;
  function beep(notes, type = 'sine', vol = 0.12) {
    if (muted) return;
    try {
      actx = actx || new (window.AudioContext || window.webkitAudioContext)();
      let t = actx.currentTime;
      for (const [freq, len] of notes) {
        const o = actx.createOscillator(), g = actx.createGain();
        o.type = type; o.frequency.value = freq;
        g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(0.001, t + len);
        o.connect(g); g.connect(actx.destination); o.start(t); o.stop(t + len);
        t += len * 0.6;
      }
    } catch {}
  }
  const sfx = {
    coin: () => beep([[988, 0.08], [1319, 0.18]], 'square', 0.05),
    level: () => beep([[523, 0.12], [659, 0.12], [784, 0.12], [1047, 0.3]], 'triangle', 0.15),
    badge: () => beep([[784, 0.1], [988, 0.1], [1175, 0.25]], 'triangle', 0.12),
    pop: () => beep([[600, 0.06]], 'sine', 0.08),
    bad: () => beep([[220, 0.15]], 'sawtooth', 0.04),
  };

  // ---------- join screen ----------
  $('name').value = store.get('ss_name') || '';
  const params = new URLSearchParams(location.search);
  if (params.get('street')) $('code').value = params.get('street').toUpperCase();
  const colorsEl = $('colors');
  for (const c of C.COLORS) {
    const b = document.createElement('div');
    b.className = 'swatch' + (c === color ? ' on' : '');
    b.style.background = c;
    b.onclick = () => { color = c; [...colorsEl.children].forEach((x) => x.classList.remove('on')); b.classList.add('on'); };
    colorsEl.appendChild(b);
  }

  function join(create) {
    const name = $('name').value.trim();
    if (!name) { $('joinError').textContent = 'Type a nickname first!'; return; }
    const code = $('code').value.trim().toUpperCase();
    if (!create && code.length !== 4) { $('joinError').textContent = 'Street codes have 4 letters.'; return; }
    store.set('ss_name', name); store.set('ss_color', color);
    socket.emit('join', { name, color, key, create, code }, (res) => {
      if (res.error) { $('joinError').textContent = res.error; return; }
      myId = res.id; streetCode = res.code;
      me.x = res.x; me.y = res.y;
      $('join').classList.add('hidden');
      $('hud').classList.remove('hidden');
      $('streetCode').textContent = streetCode;
      history.replaceState(null, '', '?street=' + streetCode);
    });
  }
  $('createBtn').onclick = () => join(true);
  $('joinBtn').onclick = () => join(false);
  $('code').addEventListener('keydown', (e) => { if (e.key === 'Enter') join(false); });

  // Rejoin automatically if the connection drops and comes back
  socket.on('connect', () => {
    if (streetCode) socket.emit('join', { name: store.get('ss_name'), color, key, code: streetCode }, () => {});
  });

  $('codeBox').onclick = () => {
    const link = location.origin + '/?street=' + streetCode;
    navigator.clipboard?.writeText(link).then(() => toast('Invite link copied! Send it to your friends.', 'good'), () => toast('Street code: ' + streetCode));
  };

  // ---------- messages from the server ----------
  socket.on('state', (s) => { snap = s; });
  socket.on('toast', (t) => { toast(t.text, t.kind); if (t.kind === 'bad') sfx.bad(); else if (t.kind === 'good') sfx.pop(); });
  socket.on('fx', (f) => { fxList.push({ ...f, born: performance.now() }); if (f.sale && f.sale === myId) sfx.coin(); });
  socket.on('badge', (d) => {
    const b = C.BADGES.find((x) => x.id === d.id);
    if (b) { toast(`${b.icon} Badge earned: ${b.name}! +${money(b.reward)}`, 'good'); sfx.badge(); }
  });
  socket.on('levelup', (d) => {
    $('luLevel').textContent = d.level;
    $('luUnlocks').innerHTML = d.unlocked.length ? '<div class="muted">New products unlocked:</div>' + d.unlocked.map((u) => `<div>${u}</div>`).join('') : '';
    const extras = [];
    for (const t of C.TIERS) if (t.level === d.level) extras.push('🏬 Store upgrade: ' + t.name);
    for (const w of Object.values(C.WORKERS)) if (w.level === d.level) extras.push(w.icon + ' Hire: ' + w.name);
    C.EXTRA_LOTS.forEach((l, i) => { if (l.level === d.level) extras.push(`🏙️ Open your ${i === 0 ? '2nd' : '3rd'} store`); });
    if (d.level === C.AUTO_ORDER_LEVEL) extras.push('🤖 Auto-order stock');
    for (const x of C.DECOR) if (x.level === d.level) extras.push(x.icon + ' Decoration: ' + x.name);
    for (const x of C.OUTFITS) if (x.level === d.level) extras.push(x.icon + ' Closet: ' + x.name);
    for (const x of C.TRAINING) if (x.level === d.level) extras.push('🎓 Worker training');
    sfx.level();
    $('luUnlocks').innerHTML += extras.map((u) => `<div>${u}</div>`).join('');
    $('levelup').classList.remove('hidden');
  });
  $('luClose').onclick = () => $('levelup').classList.add('hidden');
  $('levelup').addEventListener('pointerdown', (e) => { if (e.target.id === 'levelup') $('levelup').classList.add('hidden'); });

  function toast(text, kind = 'info') {
    const el = document.createElement('div');
    el.className = 'toast ' + kind;
    el.textContent = text;
    $('toasts').appendChild(el);
    setTimeout(() => el.remove(), 3600);
  }

  // ---------- helpers ----------
  const myPlayer = () => snap && snap.players.find((p) => p.id === myId);
  const storeByLot = (lot) => snap && snap.stores.find((s) => s.lot === lot);
  const layoutCache = new Map();
  const layoutOf = (s) => {
    const k = s.lot + ':' + s.tier;
    if (!layoutCache.has(k)) layoutCache.set(k, C.storeLayout(s.lot, s.tier));
    return layoutCache.get(k);
  };
  const inRect = (x, y, r, pad = 0) => x >= r.x - pad && x <= r.x + r.w + pad && y >= r.y - pad && y <= r.y + r.h + pad;
  const money = (n) => '$' + Math.floor(n).toLocaleString();

  function storeAtMe() {
    if (!snap) return null;
    for (const s of snap.stores) if (inRect(me.x, me.y, layoutOf(s).rect, 12)) return s;
    return null;
  }
  function lotAtMe() {
    for (let i = 0; i < C.MAX_STORES; i++) {
      const r = C.lotRect(i);
      if (inRect(me.x, me.y, r)) return i;
      // standing on the sidewalk right in front also counts
      const front = r.north ? { x: r.x, y: r.y + r.h, w: r.w, h: 45 } : { x: r.x, y: r.y - 45, w: r.w, h: 45 };
      if (inRect(me.x, me.y, front)) return i;
    }
    return -1;
  }

  // ---------- input ----------
  addEventListener('keydown', (e) => {
    if (e.target.tagName === 'INPUT' || e.target.tagName === 'SELECT') return;
    keys[e.key.toLowerCase()] = true;
    if (e.key === 'e' || e.key === 'E' || e.key === ' ') { e.preventDefault(); doAction(); }
    if (e.key === 'Escape') closePanel();
  });
  addEventListener('keyup', (e) => { keys[e.key.toLowerCase()] = false; });
  addEventListener('blur', () => { for (const k in keys) keys[k] = false; });

  canvas.addEventListener('pointerdown', (e) => {
    if (!myId) return;
    const w = screenToWorld(e.clientX, e.clientY);
    // Tapping a shelf you're next to acts on it; otherwise walk there
    me.tx = w.x; me.ty = w.y;
  });

  // ---------- context action button ----------
  let currentAction = null;
  function findAction() {
    const p = myPlayer();
    if (!p) return null;
    const s = storeAtMe();
    if (s) {
      const L = layoutOf(s);
      let best = -1, bd = 60;
      L.shelves.forEach((sh, i) => { const d = Math.hypot(sh.x - me.x, sh.y - me.y); if (d < bd) { bd = d; best = i; } });
      if (best >= 0) {
        const [prod, q] = s.shelves[best];
        const mine = s.owner === myId;
        if (!prod) return mine ? { label: '🛒 Pick a product for this shelf', run: () => openPanel(s.lot) } : null;
        const inStock = s.stock[prod] || 0;
        if (q >= C.SHELF_CAP) return null;
        if (inStock <= 0) return mine ? { label: '📦 Order more ' + C.productById[prod].icon, run: () => openPanel(s.lot) } : null;
        return { label: `${C.productById[prod].icon} Fill shelf (E)`, run: () => socket.emit('fill', { lot: s.lot, shelf: best }) };
      }
      return null;
    }
    const lot = lotAtMe();
    if (lot >= 0 && !storeByLot(lot)) {
      const n = p.stores.length;
      if (n === 0) return { label: '🏪 Claim this lot (free!)', run: () => socket.emit('claim', { lot }) };
      if (n < C.MAX_STORES_PER_PLAYER) {
        const req = C.EXTRA_LOTS[n - 1];
        return { label: `🏙️ Buy lot ${money(req.cost)} (Lv ${req.level})`, run: () => socket.emit('claim', { lot }) };
      }
    }
    return null;
  }
  function doAction() { if (currentAction) currentAction.run(); }
  $('actionBtn').onclick = doAction;

  // ---------- quick chat ----------
  $('chatMenu').innerHTML = C.CHAT.map((t, i) => `<button data-i="${i}">${t}</button>`).join('');
  $('chatBtn').onclick = () => $('chatMenu').classList.toggle('hidden');
  $('chatMenu').onclick = (e) => {
    const i = e.target.dataset.i;
    if (i !== undefined) { socket.emit('chat', { i: +i }); $('chatMenu').classList.add('hidden'); }
  };

  // ---------- store panel ----------
  let panelLot = null, panelMode = null;
  function openPanel(lot) {
    const p = myPlayer();
    if (!p || !p.stores.length) return;
    panelMode = 'store';
    panelLot = p.stores.includes(lot) ? lot : p.stores[0];
    $('panel').classList.remove('hidden');
    renderPanel(true);
  }
  function openCloset() {
    panelMode = 'closet'; panelLot = -1;
    $('panel').classList.remove('hidden');
    renderPanel(true);
  }
  function closePanel() { $('panel').classList.add('hidden'); panelLot = null; panelMode = null; }
  $('panelClose').onclick = closePanel;
  $('panel').addEventListener('pointerdown', (e) => { if (e.target.id === 'panel') closePanel(); });
  $('closetBtn').onclick = () => openCloset();
  const muteBtn = $('muteBtn');
  const showMute = () => { muteBtn.textContent = muted ? '🔇' : '🔊'; };
  showMute();
  muteBtn.onclick = () => { muted = !muted; store.set('ss_mute', muted ? '1' : '0'); showMute(); sfx.pop(); };
  $('storeBtn').onclick = () => { const s = storeAtMe(); openPanel(s && s.owner === myId ? s.lot : null); };

  const stars = (r) => '★'.repeat(Math.round(r)) + '☆'.repeat(5 - Math.round(r));

  let panelSig = '';
  function renderPanel(force) {
    if (panelLot === null) return;
    if (panelMode === 'closet') return renderCloset(force);
    const p = myPlayer(), s = storeByLot(panelLot);
    if (!p || !s) { closePanel(); return; }
    const focused = document.activeElement && document.activeElement.tagName === 'SELECT';
    const sig = JSON.stringify([s, p.money, p.level, p.stores, snap.trend]);
    if (!force && (focused || sig === panelSig)) return;
    panelSig = sig;
    const tier = C.TIERS[s.tier], next = C.TIERS[s.tier + 1];
    const unlocked = C.PRODUCTS.filter((x) => x.level <= p.level);
    let h = '';
    if (p.stores.length > 1) {
      h += '<div class="tabs">' + p.stores.map((l, i) => `<button data-tab="${l}" class="${l === s.lot ? 'on' : ''}">Store ${i + 1}</button>`).join('') + '</div>';
    }
    h += `<h2>${esc(s.name)} <button class="btn small" data-rename>✏️</button></h2>
      <div class="muted">${tier.name} · <span style="color:#f5b301">${stars(s.rating)}</span> · ${s.sales} items sold</div>
      <div class="jump">${[['shelves', '🧺 Shelves'], ['stock', '📦 Stock'], ['workers', '👩‍💼 Workers'], ['decorate', '🎨 Decorate'], ['grow', '🏗️ Grow']]
        .map(([id, t]) => `<button data-jump="${id}">${t}</button>`).join('')}</div>`;

    h += '<h3 id="sec-shelves">🧺 Shelves</h3><div class="muted">Choose what each shelf sells, then walk to the shelf and press <b>E</b> (or tap the green button) to fill it.</div>';
    s.shelves.forEach(([prod, q], i) => {
      h += `<div class="shelfrow"><b>#${i + 1}</b><select data-shelf="${i}"><option value="">— empty —</option>` +
        unlocked.map((x) => `<option value="${x.id}" ${x.id === prod ? 'selected' : ''}>${x.icon} ${x.name} (${money(x.price)})</option>`).join('') +
        `</select><span class="q">${prod ? q + '/' + C.SHELF_CAP : ''}</span></div>`;
    });

    h += `<h3 id="sec-stock">📦 Order stock</h3><div class="muted">Each box has ${C.PACK_SIZE} items and goes to your stockroom. 🔥 = trending now.</div><div class="grid">`;
    for (const x of C.PRODUCTS) {
      const locked = x.level > p.level;
      const cost = x.cost * C.PACK_SIZE;
      h += `<div class="prod ${locked ? 'locked' : ''} ${x.cat === snap.trend ? 'hot' : ''}">
        <div class="ic">${x.icon}</div><div class="nm">${x.name}${x.cat === snap.trend ? ' 🔥' : ''}</div>
        <div class="pr">Sells for ${money(x.price)} · In stock: ${s.stock[x.id] || 0}</div>
        ${locked ? `<div class="muted">🔒 Level ${x.level}</div>` : `<button class="btn small green" data-order="${x.id}" ${p.money < cost ? 'disabled' : ''}>Buy box ${money(cost)}</button>`}
      </div>`;
    }
    h += '</div>';

    h += '<h3 id="sec-workers">👩‍💼 Workers</h3><div class="workers">';
    for (const [kind, W] of Object.entries(C.WORKERS)) {
      const have = kind === 'cashier' ? s.cashiers : s.stockers;
      const max = kind === 'cashier' ? W.max : s.tier + 1;
      const locked = p.level < W.level;
      h += `<div class="worker"><b>${W.icon} ${W.name}</b> <span class="muted">(${have}/${max})</span><div class="muted">${W.desc}</div>
        ${locked ? `<div class="muted">🔒 Level ${W.level}</div>` : have >= max ? '<div class="muted">✅ Full team</div>' :
        `<button class="btn small blue" data-hire="${kind}" ${p.money < W.cost ? 'disabled' : ''}>Hire ${money(W.cost)}</button>`}</div>`;
    }
    h += `<div class="worker"><b>🤖 Auto-order</b><div class="muted">Buys a new box when the stockroom runs low.</div>
      ${p.level < C.AUTO_ORDER_LEVEL ? `<div class="muted">🔒 Level ${C.AUTO_ORDER_LEVEL}</div>` :
      `<button class="btn small ${s.autoOrder ? 'green' : ''}" data-auto>${s.autoOrder ? 'ON' : 'OFF'}</button>`}</div>`;
    const T = C.TRAINING[s.training];
    h += `<div class="worker"><b>🎓 Training</b> <span class="muted">(${s.training}/${C.TRAINING.length})</span><div class="muted">Makes cashiers and stockers work faster.</div>
      ${!T ? '<div class="muted">✅ Fully trained</div>' : p.level < T.level ? `<div class="muted">🔒 Level ${T.level}</div>` :
      `<button class="btn small blue" data-train ${p.money < T.cost ? 'disabled' : ''}>Train ${money(T.cost)}</button>`}</div></div>`;

    h += '<h3 id="sec-decorate">🎨 Decorate</h3><div class="muted">Decorations bring in more shoppers!</div><div class="floors">' +
      C.FLOORS.map((f, i) => `<button class="floorbtn ${i === s.floor ? 'on' : ''}" style="background:${f}" data-floor="${i}" title="Floor color"></button>`).join('') + '</div><div class="grid">';
    for (const x of C.DECOR) {
      const owned = s.decor.includes(x.id), locked = x.level > p.level;
      h += `<div class="prod ${locked ? 'locked' : ''}"><div class="ic">${x.icon}</div><div class="nm">${x.name}</div>
        <div class="pr">+${Math.round(x.appeal * 100)}% shoppers</div>
        ${owned ? '<div class="muted">✅ In your store</div>' : locked ? `<div class="muted">🔒 Level ${x.level}</div>` :
        `<button class="btn small green" data-decor="${x.id}" ${p.money < x.cost ? 'disabled' : ''}>Buy ${money(x.cost)}</button>`}</div>`;
    }
    h += '</div>';

    h += '<h3 id="sec-grow">🏗️ Grow your business</h3>';
    if (next) {
      h += `<div class="upgrade"><b>Upgrade to ${next.name}</b> — ${next.shelves} shelves, more customers.<br>
        ${p.level < next.level ? `<span class="muted">🔒 Level ${next.level}</span>` :
        `<button class="btn small gold" data-upgrade ${p.money < next.cost ? 'disabled' : ''}>Upgrade ${money(next.cost)}</button>`}</div>`;
    } else h += '<div class="upgrade">🏆 Your store is the biggest size!</div>';
    const n = p.stores.length;
    if (n < C.MAX_STORES_PER_PLAYER) {
      const req = C.EXTRA_LOTS[n - 1];
      h += `<div class="upgrade"><b>Open store #${n + 1}</b> — walk to any FOR SALE lot on the street. Needs level ${req.level} and ${money(req.cost)}.</div>`;
    }
    $('panelBody').innerHTML = h;
  }
  function renderCloset(force) {
    const p = myPlayer();
    if (!p) return;
    const sig = JSON.stringify([p.money, p.level, p.outfits, p.hat, p.pet, p.badges, p.stats]);
    if (!force && sig === panelSig) return;
    panelSig = sig;
    let h = '<h2>👗 Closet</h2><div class="muted">Buy hats and pets for your character. Your friends will see them!</div>';
    for (const [slot, title] of [['hat', '🎩 Hats'], ['pet', '🐾 Pets']]) {
      h += `<h3>${title}</h3><div class="grid">`;
      h += `<div class="prod ${!p[slot] ? 'hot' : ''}"><div class="ic">🚫</div><div class="nm">None</div><div class="pr">&nbsp;</div>
        <button class="btn small" data-slot="${slot}" data-wear="">${!p[slot] ? 'Wearing' : 'Take off'}</button></div>`;
      for (const x of C.OUTFITS.filter((o) => o.slot === slot)) {
        const owned = p.outfits.includes(x.id), locked = x.level > p.level, on = p[slot] === x.id;
        h += `<div class="prod ${locked ? 'locked' : ''} ${on ? 'hot' : ''}"><div class="ic">${x.icon}</div><div class="nm">${x.name}</div><div class="pr">&nbsp;</div>
          ${on ? '<div class="muted">✅ Wearing</div>' : owned ? `<button class="btn small blue" data-slot="${slot}" data-wear="${x.id}">Wear</button>` :
          locked ? `<div class="muted">🔒 Level ${x.level}</div>` :
          `<button class="btn small green" data-buy="${x.id}" ${p.money < x.cost ? 'disabled' : ''}>Buy ${money(x.cost)}</button>`}</div>`;
      }
      h += '</div>';
    }
    h += `<h3>🏅 Badges (${p.badges.length}/${C.BADGES.length})</h3><div class="badges">`;
    const vals = { ...p.stats, level: p.level, stores: p.stores.length };
    for (const b of C.BADGES) {
      const got = p.badges.includes(b.id);
      const prog = Math.min(b.goal, vals[b.stat] || 0);
      h += `<div class="badge ${got ? 'got' : ''}"><div class="ic">${b.icon}</div><div><b>${b.name}</b><div class="muted">${b.desc} · reward ${money(b.reward)}</div>
        ${got ? '<div class="done">✅ Earned</div>' : `<div class="bar"><div style="width:${(prog / b.goal) * 100}%"></div></div><div class="muted">${prog.toLocaleString()} / ${b.goal.toLocaleString()}</div>`}</div></div>`;
    }
    h += '</div>';
    $('panelBody').innerHTML = h;
  }
  const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

  $('panelBody').addEventListener('change', (e) => {
    const i = e.target.dataset.shelf;
    if (i !== undefined) { socket.emit('setShelf', { lot: panelLot, shelf: +i, product: e.target.value || null }); e.target.blur(); }
  });
  $('panelBody').addEventListener('click', (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const d = b.dataset;
    if (d.jump) { const el = document.getElementById('sec-' + d.jump); if (el) el.scrollIntoView({ behavior: 'smooth' }); }
    else if (d.tab) { panelLot = +d.tab; renderPanel(true); }
    else if (d.order) socket.emit('order', { lot: panelLot, product: d.order, packs: 1 });
    else if (d.hire) socket.emit('hire', { lot: panelLot, kind: d.hire });
    else if ('upgrade' in d) socket.emit('upgrade', { lot: panelLot });
    else if ('auto' in d) socket.emit('autoOrder', { lot: panelLot });
    else if ('train' in d) socket.emit('train', { lot: panelLot });
    else if (d.decor) socket.emit('decor', { lot: panelLot, id: d.decor });
    else if (d.floor !== undefined) socket.emit('floor', { lot: panelLot, i: +d.floor });
    else if (d.buy) socket.emit('buyOutfit', { id: d.buy });
    else if (d.wear !== undefined) socket.emit('wear', { slot: d.slot, id: d.wear || null });
    else if ('rename' in d) {
      const name = prompt('New store name:', storeByLot(panelLot).name);
      if (name) socket.emit('rename', { lot: panelLot, name });
    }
  });

  // ---------- HUD ----------
  function goalText(p) {
    if (!p.stores.length) return '👉 Walk to a FOR SALE lot and claim it for your first shop!';
    const s = storeByLot(p.stores[0]);
    if (!s) return '';
    const shelves = s.shelves;
    if (!shelves.some(([prod]) => prod)) return '👉 Open the 🏪 Store menu and pick products for your shelves.';
    const totalStock = Object.values(s.stock).reduce((a, b) => a + b, 0);
    if (!shelves.some(([, q]) => q > 0) && totalStock === 0) return '👉 Order a box of stock in the 🏪 Store menu.';
    if (!shelves.some(([, q]) => q > 0)) return '👉 Walk to a shelf and press E (or tap the green button) to fill it.';
    if (!s.cashiers && s.queue > 0) return '👉 Customers are waiting! Stand behind the 🧾 register to ring them up.';
    if (p.level < 3) return '💡 Keep shelves full and ring up customers to level up!';
    return '';
  }
  let hudTimer = 0;
  function updateHud() {
    const p = myPlayer();
    if (!p) return;
    $('money').textContent = money(p.money);
    $('level').textContent = p.level;
    $('xpfill').style.width = Math.min(100, (p.xp / C.xpForLevel(p.level)) * 100) + '%';
    const cat = C.CATEGORIES[snap.trend];
    $('trend').textContent = snap.rush ? `🚌 RUSH HOUR! ${snap.rush}s · 🔥 ${cat.name}` : `🔥 Trending: ${cat.name}`;
    $('trend').classList.toggle('rush', !!snap.rush);
    $('goal').textContent = goalText(p);
    const ranked = [...snap.players].sort((a, b) => b.level - a.level || b.money - a.money);
    $('leaders').innerHTML = '<h4>🏆 Street leaders</h4>' + ranked.map((x) =>
      `<div class="${x.online ? '' : 'off'}"><span class="dot" style="background:${x.color}"></span>${esc(x.name)} · Lv ${x.level}</div>`).join('');
    $('storeBtn').classList.toggle('hidden', !p.stores.length);
    currentAction = findAction();
    $('actionBtn').classList.toggle('hidden', !currentAction);
    if (currentAction) $('actionBtn').textContent = currentAction.label;
    if (panelLot !== null) renderPanel(false);
  }

  // ---------- movement ----------
  let sendAcc = 0;
  function moveMe(dt) {
    let dx = 0, dy = 0;
    if (keys['arrowleft'] || keys['a']) dx -= 1;
    if (keys['arrowright'] || keys['d']) dx += 1;
    if (keys['arrowup'] || keys['w']) dy -= 1;
    if (keys['arrowdown'] || keys['s']) dy += 1;
    if (dx || dy) { me.tx = null; }
    else if (me.tx !== null) {
      const ddx = me.tx - me.x, ddy = me.ty - me.y, d = Math.hypot(ddx, ddy);
      if (d < 4) me.tx = null; else { dx = ddx / d; dy = ddy / d; }
    }
    const len = Math.hypot(dx, dy);
    if (len) {
      me.x += (dx / len) * C.PLAYER_SPEED * dt;
      me.y += (dy / len) * C.PLAYER_SPEED * dt;
      me.x = Math.max(10, Math.min(C.WORLD_W - 10, me.x));
      me.y = Math.max(10, Math.min(C.WORLD_H - 10, me.y));
    }
    sendAcc += dt;
    if (sendAcc > 0.066) { sendAcc = 0; socket.emit('move', { x: Math.round(me.x), y: Math.round(me.y) }); }
  }

  // ---------- drawing ----------
  let cam = { x: 0, y: 0, z: 1 };
  function resize() {
    const dpr = Math.min(2, window.devicePixelRatio || 1);
    canvas.width = innerWidth * dpr; canvas.height = innerHeight * dpr;
  }
  addEventListener('resize', resize); resize();
  function screenToWorld(sx, sy) {
    const dpr = canvas.width / innerWidth;
    return { x: (sx * dpr - canvas.width / 2) / cam.z + cam.x, y: (sy * dpr - canvas.height / 2) / cam.z + cam.y };
  }

  function roundRect(x, y, w, h, r) {
    ctx.beginPath();
    ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r);
    ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath();
  }
  function text(t, x, y, size, color = '#3b2d4a', weight = 600, align = 'center') {
    ctx.font = `${weight} ${size}px Fredoka, system-ui, sans-serif`;
    ctx.textAlign = align; ctx.textBaseline = 'middle';
    ctx.fillStyle = color; ctx.fillText(t, x, y);
  }
  function outlinedText(t, x, y, size, color) {
    ctx.font = `700 ${size}px Fredoka, system-ui, sans-serif`;
    ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
    ctx.lineWidth = 4; ctx.strokeStyle = 'rgba(255,255,255,.9)'; ctx.strokeText(t, x, y);
    ctx.fillStyle = color; ctx.fillText(t, x, y);
  }
  function bubble(t, x, y, size = 14) {
    ctx.font = `600 ${size}px Fredoka, system-ui, sans-serif`;
    const w = ctx.measureText(t).width + 14;
    ctx.fillStyle = '#fff'; roundRect(x - w / 2, y - size, w, size * 2, 10); ctx.fill();
    ctx.strokeStyle = 'rgba(0,0,0,.15)'; ctx.lineWidth = 2; ctx.stroke();
    ctx.beginPath(); ctx.moveTo(x - 5, y + size); ctx.lineTo(x, y + size + 7); ctx.lineTo(x + 5, y + size); ctx.fill();
    text(t, x, y + 1, size);
  }

  // A cute little person, seen from the front
  function person(x, y, shirt, scale = 1, opts = {}) {
    const s = scale;
    ctx.fillStyle = 'rgba(0,0,0,.15)';
    ctx.beginPath(); ctx.ellipse(x, y + 2, 11 * s, 4 * s, 0, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = shirt; roundRect(x - 9 * s, y - 20 * s, 18 * s, 20 * s, 7 * s); ctx.fill();
    if (opts.apron) { ctx.fillStyle = opts.apron; roundRect(x - 6 * s, y - 15 * s, 12 * s, 14 * s, 3 * s); ctx.fill(); }
    ctx.fillStyle = opts.skin || '#ffd9b8';
    ctx.beginPath(); ctx.arc(x, y - 28 * s, 10 * s, 0, Math.PI * 2); ctx.fill();
    ctx.fillStyle = opts.hair || '#5b3a29';
    ctx.beginPath(); ctx.arc(x, y - 31 * s, 10 * s, Math.PI, Math.PI * 2); ctx.fill();
    ctx.fillStyle = '#3b2d4a';
    ctx.beginPath(); ctx.arc(x - 3.5 * s, y - 27 * s, 1.4 * s, 0, 7); ctx.arc(x + 3.5 * s, y - 27 * s, 1.4 * s, 0, 7); ctx.fill();
    if (opts.ring) { ctx.strokeStyle = opts.ring; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(x, y - 18 * s, 22 * s, 0, 7); ctx.stroke(); }
  }

  const HAIR = ['#5b3a29', '#2b1d14', '#d9a05b', '#a0522d', '#1a1a1a', '#e6c07b'];
  const SKIN = ['#ffd9b8', '#f1c27d', '#c68642', '#8d5524', '#ffe0bd', '#e0ac69'];
  const hash = (str) => { let h = 0; for (const c of str) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h); };

  function smooth(id, x, y, dt) {
    let s = shown.get(id);
    if (!s) { s = { x, y }; shown.set(id, s); }
    const k = Math.min(1, dt * 12);
    s.x += (x - s.x) * k; s.y += (y - s.y) * k;
    s.seen = true;
    return s;
  }

  function drawGround() {
    // grass
    ctx.fillStyle = '#9bd77a'; ctx.fillRect(-500, -500, C.WORLD_W + 1000, C.WORLD_H + 1000);
    // sidewalks + road
    ctx.fillStyle = '#e8e1d9'; ctx.fillRect(-500, 340, C.WORLD_W + 1000, 60); ctx.fillRect(-500, 500, C.WORLD_W + 1000, 60);
    ctx.fillStyle = '#d9cfc4';
    for (let x = -500; x < C.WORLD_W + 500; x += 40) { ctx.fillRect(x, 340, 2, 60); ctx.fillRect(x, 500, 2, 60); }
    ctx.fillStyle = '#5d5a6b'; ctx.fillRect(-500, 400, C.WORLD_W + 1000, 100);
    ctx.fillStyle = '#ffe066';
    for (let x = -500; x < C.WORLD_W + 500; x += 60) ctx.fillRect(x, 448, 32, 4);
    // crosswalks
    for (const cx of [C.MARGIN - 50, C.WORLD_W / 2, C.WORLD_W - C.MARGIN + 50]) {
      ctx.fillStyle = '#fff';
      for (let y = 405; y < 495; y += 14) ctx.fillRect(cx - 25, y, 50, 8);
    }
    // street lamps & trees between lots
    for (let i = 0; i <= 6; i++) {
      const x = C.MARGIN - C.LOT_GAP / 2 + i * (C.LOT_W + C.LOT_GAP);
      tree(x, 320); tree(x, 590);
    }
    text('🛍️ SHOPSTREET 🛍️', C.WORLD_W / 2, 450, 20, 'rgba(255,255,255,.35)', 700);
  }
  function tree(x, y) {
    ctx.fillStyle = '#8b5a2b'; ctx.fillRect(x - 3, y - 10, 6, 14);
    ctx.fillStyle = '#4caf50'; ctx.beginPath(); ctx.arc(x, y - 18, 14, 0, 7); ctx.fill();
    ctx.fillStyle = '#66c96a'; ctx.beginPath(); ctx.arc(x - 4, y - 22, 7, 0, 7); ctx.fill();
  }

  function drawLot(i) {
    const r = C.lotRect(i);
    const s = storeByLot(i);
    ctx.fillStyle = '#b5e39a'; roundRect(r.x, r.y, r.w, r.h, 16); ctx.fill();
    if (!s) {
      ctx.setLineDash([10, 8]); ctx.strokeStyle = 'rgba(255,255,255,.8)'; ctx.lineWidth = 3;
      roundRect(r.x + 10, r.y + 10, r.w - 20, r.h - 20, 12); ctx.stroke(); ctx.setLineDash([]);
      const sy = r.north ? r.y + r.h - 50 : r.y + 50;
      ctx.fillStyle = '#8b5a2b'; ctx.fillRect(r.x + r.w / 2 - 3, sy - 5, 6, 30);
      ctx.fillStyle = '#fff'; roundRect(r.x + r.w / 2 - 60, sy - 30, 120, 36, 8); ctx.fill();
      ctx.strokeStyle = '#ff5fa8'; ctx.lineWidth = 3; ctx.stroke();
      text('FOR SALE', r.x + r.w / 2, sy - 12, 18, '#ff4fa3', 700);
      text('Lot ' + (i + 1), r.x + r.w / 2, r.north ? r.y + 40 : r.y + r.h - 40, 14, 'rgba(59,45,74,.4)');
    }
  }

  function drawStore(s) {
    const L = layoutOf(s);
    const R = L.rect;
    const owner = snap.players.find((p) => p.id === s.owner);
    const tint = owner ? owner.color : '#ccc';
    // floor
    ctx.fillStyle = C.FLOORS[s.floor] || C.FLOORS[0]; ctx.fillRect(R.x, R.y, R.w, R.h);
    ctx.fillStyle = 'rgba(0,0,0,.035)';
    for (let x = 0; x < R.w; x += 20) for (let y = 0; y < R.h; y += 20) if (((x + y) / 20) % 2 === 0) ctx.fillRect(R.x + x, R.y + y, 20, 20);
    // walls with a door gap
    ctx.strokeStyle = tint; ctx.lineWidth = 8; ctx.lineCap = 'round';
    const frontY = L.dir < 0 ? R.y + R.h : R.y, backY = L.dir < 0 ? R.y : R.y + R.h;
    ctx.beginPath();
    ctx.moveTo(L.door.x - 26, frontY); ctx.lineTo(R.x, frontY); ctx.lineTo(R.x, backY); ctx.lineTo(R.x + R.w, backY);
    ctx.lineTo(R.x + R.w, frontY); ctx.lineTo(L.door.x + 26, frontY);
    ctx.stroke();
    // doormat
    ctx.fillStyle = '#ffb3d9'; ctx.fillRect(L.door.x - 20, frontY - 5, 40, 10);
    // decorations
    s.decor.forEach((id, i) => { const spot = L.decorSpots[i]; if (spot) text(C.decorById[id].icon, spot.x, spot.y, 20); });
    // stockroom
    const stockCount = Object.values(s.stock).reduce((a, b) => a + b, 0);
    ctx.fillStyle = '#c99a6b'; roundRect(L.stockroom.x - 22, L.stockroom.y - 14, 44, 28, 5); ctx.fill();
    ctx.strokeStyle = '#a77a4f'; ctx.lineWidth = 2; ctx.stroke();
    text('📦' + stockCount, L.stockroom.x, L.stockroom.y + 1, 12, '#fff', 700);
    // shelves
    s.shelves.forEach(([prod, q], i) => {
      const sh = L.shelves[i];
      if (!sh) return;
      const P = prod && C.productById[prod];
      ctx.fillStyle = P ? C.CATEGORIES[P.cat].color : '#ddd';
      roundRect(sh.x - 26, sh.y - 11, 52, 22, 6); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,.55)'; ctx.fillRect(sh.x - 22, sh.y - 1, 44, 2);
      if (P) {
        const shownItems = Math.min(q, 4);
        for (let k = 0; k < shownItems; k++) text(P.icon, sh.x - 18 + k * 12, sh.y - 1, 11);
        if (q === 0) text('EMPTY', sh.x, sh.y, 11, '#e0245e', 700);
        ctx.fillStyle = '#fff'; ctx.beginPath(); ctx.arc(sh.x + 26, sh.y - 10, 9, 0, 7); ctx.fill();
        text(String(q), sh.x + 26, sh.y - 9, 11, q ? '#3b2d4a' : '#e0245e', 700);
      } else text('empty shelf', sh.x, sh.y, 10, '#999');
    });
    // register counter
    ctx.fillStyle = '#8f6bd8'; roundRect(L.register.x - 22, L.register.y - 9, 44, 18, 5); ctx.fill();
    text('🧾', L.register.x, L.register.y, 12);
    if (s.checkout > 0) {
      ctx.fillStyle = '#eee'; ctx.fillRect(L.register.x - 20, L.register.y - 20, 40, 5);
      ctx.fillStyle = '#2ec27e'; ctx.fillRect(L.register.x - 20, L.register.y - 20, 40 * s.checkout, 5);
    }
    // sign
    const signY = L.dir < 0 ? R.y + R.h + 22 : R.y - 22;
    const label = s.name;
    ctx.font = '700 15px Fredoka, system-ui, sans-serif';
    const w = Math.max(ctx.measureText(label).width, 70) + 24;
    ctx.fillStyle = tint; roundRect(L.door.x - w / 2 - 70, signY - 15, w, 30, 10); ctx.fill();
    text(label, L.door.x - 70, signY - 3, 15, '#fff', 700);
    text('★'.repeat(Math.round(s.rating)) + '☆'.repeat(5 - Math.round(s.rating)), L.door.x - 70, signY + 9, 9, '#fff5b0', 700);
    text(C.TIERS[s.tier].name, R.x + R.w / 2, L.dir < 0 ? R.y + 14 : R.y + R.h - 14, 11, 'rgba(59,45,74,.35)', 700);
  }

  function frame(t) {
    const dt = Math.min(0.05, (t - (frame.last || t)) / 1000);
    frame.last = t;
    requestAnimationFrame(frame);
    if (!myId || !snap) { drawIdle(t); return; }
    moveMe(dt);
    hudTimer += dt;
    if (hudTimer > 0.15) { hudTimer = 0; updateHud(); }

    // camera follows you; zoom so the whole street height roughly fits
    const zTarget = Math.max(0.55, Math.min(1.25, canvas.height / 760));
    cam.z = zTarget;
    const halfW = canvas.width / 2 / cam.z, halfH = canvas.height / 2 / cam.z;
    cam.x = Math.max(halfW - 60, Math.min(C.WORLD_W - halfW + 60, me.x));
    if (halfW * 2 > C.WORLD_W + 120) cam.x = C.WORLD_W / 2;
    const topPad = 120 / cam.z;
    cam.y = Math.max(halfH - topPad, Math.min(C.WORLD_H - halfH + 40, me.y - 70));
    if (halfH * 2 > C.WORLD_H + topPad + 40) cam.y = (C.WORLD_H - topPad + 40) / 2;

    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#9bd77a'; ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.setTransform(cam.z, 0, 0, cam.z, canvas.width / 2 - cam.x * cam.z, canvas.height / 2 - cam.y * cam.z);

    drawGround();
    for (let i = 0; i < C.MAX_STORES; i++) drawLot(i);
    for (const s of snap.stores) drawStore(s);

    // tap target marker
    if (me.tx !== null) { ctx.strokeStyle = 'rgba(255,95,168,.8)'; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(me.tx, me.ty, 10, 0, 7); ctx.stroke(); }

    // collect everyone and draw back-to-front
    for (const v of shown.values()) v.seen = false;
    const ents = [];
    for (const n of snap.npcs) {
      const [id, x, y, look, vip, wish, mood, carry] = n;
      const s = smooth(id, x, y, dt);
      ents.push({ y: s.y, draw: () => {
        const h = hash(id);
        person(s.x, s.y, look, 0.85, { hair: HAIR[h % 6], skin: SKIN[(h >> 3) % 6], ring: vip ? '#ffd700' : null });
        if (vip) text('👑', s.x, s.y - 46, 14);
        if (carry) text('🛍️' + carry, s.x + 14, s.y - 8, 10, '#3b2d4a', 700);
        if (mood) text(mood, s.x, s.y - (vip ? 60 : 48), 18);
        else if (wish) bubble(wish, s.x + 16, s.y - 52, 12);
      } });
    }
    for (const w of snap.workers) {
      const [id, kind, x, y, carry] = w;
      const s = smooth(id, x, y, dt);
      ents.push({ y: s.y, draw: () => {
        person(s.x, s.y, '#ffffff', 0.9, { apron: kind === 'cashier' ? '#8f6bd8' : '#2ec27e', hair: HAIR[hash(id) % 6], skin: SKIN[hash(id) % 6] });
        text(kind === 'cashier' ? '🧾' : '📦', s.x, s.y - 46, 12);
        if (carry) text(carry, s.x + 12, s.y - 10, 14);
      } });
    }
    for (const p of snap.players) {
      if (!p.online) continue;
      const isMe = p.id === myId;
      const s = isMe ? { x: me.x, y: me.y } : smooth(p.id, p.x, p.y, dt);
      ents.push({ y: s.y, draw: () => {
        if (isMe) { ctx.fillStyle = 'rgba(255,255,255,.5)'; ctx.beginPath(); ctx.ellipse(s.x, s.y + 2, 18, 7, 0, 0, 7); ctx.fill(); }
        if (p.pet) {
          const pet = smooth('pet:' + p.id, s.x - 24, s.y + 4, dt * 0.35);
          text(C.outfitById[p.pet].icon, pet.x, pet.y - 10, 22);
        }
        person(s.x, s.y, p.color, 1.15, { hair: HAIR[hash(p.id) % 6] });
        if (p.hat) text(C.outfitById[p.hat].icon, s.x, s.y - 44, 20);
        outlinedText(p.name + ' · ' + p.level, s.x, s.y - 52, 13, p.color);
        if (p.chat) bubble(p.chat, s.x, s.y - 78, 13);
      } });
    }
    ents.sort((a, b) => a.y - b.y).forEach((e) => e.draw());
    for (const [id, v] of shown) if (!v.seen) shown.delete(id);

    // floating "+$" texts
    const now = performance.now();
    for (let i = fxList.length - 1; i >= 0; i--) {
      const f = fxList[i], age = (now - f.born) / 1000;
      if (age > 1.6) { fxList.splice(i, 1); continue; }
      ctx.globalAlpha = 1 - age / 1.6;
      outlinedText(f.text, f.x, f.y - age * 40, 16, f.color);
      ctx.globalAlpha = 1;
    }
  }
  function drawIdle(t) {
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = '#9bd77a'; ctx.fillRect(0, 0, canvas.width, canvas.height);
  }
  if (params.has('debug')) window.ssDebug = { me, socket, get snap() { return snap; } };
  requestAnimationFrame(frame);
})();
