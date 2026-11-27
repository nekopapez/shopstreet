// ShopStreet game settings, shared by the server and the browser.
// Change numbers here to rebalance the game.
(function (root) {
  const CONFIG = {
    MAX_STORES: 12,            // lots on one street
    MAX_PLAYERS: 12,
    MAX_STORES_PER_PLAYER: 3,
    START_MONEY: 100,
    PLAYER_SPEED: 170,         // pixels per second
    NPC_SPEED: 65,
    MAX_NPCS: 90,
    SHELF_CAP: 8,
    PACK_SIZE: 10,             // items per stock order
    TICK_MS: 100,              // server updates 10x per second

    // World layout (pixels)
    LOT_W: 360, LOT_H: 300, LOT_GAP: 20, MARGIN: 100,
    NORTH_TOP: 40,             // north lots span 40..340
    STREET_TOP: 340,           // sidewalk 340-400, road 400-500, sidewalk 500-560
    SOUTH_TOP: 560,            // south lots span 560..860
    WORLD_H: 900,

    CATEGORIES: {
      makeup: { name: 'Makeup', color: '#ff6fb5' },
      squishy: { name: 'Squishies', color: '#7dd6ff' },
      clothes: { name: 'Clothes', color: '#ffc04d' },
    },

    // cost = what you pay the supplier per item, price = what customers pay
    PRODUCTS: [
      { id: 'lipgloss',  name: 'Lip Gloss',          cat: 'makeup',  icon: '💄', cost: 2,  price: 5,   level: 1 },
      { id: 'minisq',    name: 'Mini Squishy',       cat: 'squishy', icon: '🍡', cost: 1,  price: 4,   level: 1 },
      { id: 'socks',     name: 'Fun Socks',          cat: 'clothes', icon: '🧦', cost: 2,  price: 6,   level: 1 },
      { id: 'kittysq',   name: 'Kitty Squishy',      cat: 'squishy', icon: '🐱', cost: 3,  price: 8,   level: 2 },
      { id: 'nails',     name: 'Nail Polish',        cat: 'makeup',  icon: '💅', cost: 3,  price: 8,   level: 3 },
      { id: 'tshirt',    name: 'T-Shirt',            cat: 'clothes', icon: '👕', cost: 5,  price: 12,  level: 3 },
      { id: 'donutsq',   name: 'Donut Squishy',      cat: 'squishy', icon: '🍩', cost: 4,  price: 10,  level: 4 },
      { id: 'palette',   name: 'Eyeshadow Palette',  cat: 'makeup',  icon: '🎨', cost: 6,  price: 15,  level: 5 },
      { id: 'cap',       name: 'Cool Cap',           cat: 'clothes', icon: '🧢', cost: 6,  price: 14,  level: 5 },
      { id: 'hoodie',    name: 'Hoodie',             cat: 'clothes', icon: '🧥', cost: 12, price: 28,  level: 6 },
      { id: 'unisq',     name: 'Unicorn Squishy',    cat: 'squishy', icon: '🦄', cost: 8,  price: 19,  level: 7 },
      { id: 'glitter',   name: 'Glitter Set',        cat: 'makeup',  icon: '✨', cost: 10, price: 24,  level: 8 },
      { id: 'sneakers',  name: 'Sneakers',           cat: 'clothes', icon: '👟', cost: 20, price: 48,  level: 9 },
      { id: 'mirror',    name: 'Sparkle Mirror',     cat: 'makeup',  icon: '🪞', cost: 8,  price: 20,  level: 10 },
      { id: 'octosq',    name: 'Jumbo Octopus',      cat: 'squishy', icon: '🐙', cost: 15, price: 36,  level: 11 },
      { id: 'dress',     name: 'Party Dress',        cat: 'clothes', icon: '👗', cost: 30, price: 70,  level: 12 },
      { id: 'kit',       name: 'Pro Makeup Kit',     cat: 'makeup',  icon: '💋', cost: 25, price: 60,  level: 13 },
      { id: 'shades',    name: 'Designer Shades',    cat: 'clothes', icon: '🕶️', cost: 35, price: 80,  level: 14 },
      { id: 'rainbowsq', name: 'Rainbow Collectible',cat: 'squishy', icon: '🌈', cost: 40, price: 95,  level: 15 },
      { id: 'tiara',     name: 'Glam Tiara',         cat: 'makeup',  icon: '👑', cost: 50, price: 120, level: 17 },
      { id: 'bag',       name: 'Designer Bag',       cat: 'clothes', icon: '👜', cost: 80, price: 190, level: 18 },
    ],

    // Store sizes. Upgrading needs the level AND the money.
    TIERS: [
      { name: 'Kiosk',            w: 180, h: 170, shelves: 2,  level: 1,  cost: 0 },
      { name: 'Small Shop',       w: 240, h: 190, shelves: 4,  level: 3,  cost: 600 },
      { name: 'Boutique',         w: 300, h: 230, shelves: 6,  level: 6,  cost: 3000 },
      { name: 'Department Store', w: 330, h: 260, shelves: 9,  level: 10, cost: 12000 },
      { name: 'Mega Store',       w: 350, h: 285, shelves: 12, level: 15, cost: 50000 },
    ],

    // Extra store locations: [2nd store, 3rd store]
    EXTRA_LOTS: [
      { level: 7,  cost: 2500 },
      { level: 13, cost: 20000 },
    ],

    WORKERS: {
      cashier: { name: 'Cashier', icon: '🧾', level: 2, cost: 250, max: 1, desc: 'Rings up customers at the register.' },
      stocker: { name: 'Stocker', icon: '📦', level: 3, cost: 400, maxPerTier: true, desc: 'Refills shelves from the stockroom.' },
    },
    AUTO_ORDER_LEVEL: 5,       // unlocks the "Manager" auto-order switch

    // Worker training makes cashiers and stockers faster (per store)
    TRAINING: [
      { level: 4,  cost: 500,   checkout: 1.25, stockSpeed: 100 },
      { level: 8,  cost: 2500,  checkout: 0.95, stockSpeed: 120 },
      { level: 12, cost: 10000, checkout: 0.7,  stockSpeed: 145 },
    ],
    BASE_CHECKOUT: 1.6, BASE_STOCK_SPEED: 85, PLAYER_CHECKOUT: 0.9,

    // Decorations make a store prettier AND bring in more shoppers (appeal bonus)
    DECOR: [
      { id: 'plant',    name: 'Potted Plant',  icon: '🪴', level: 2,  cost: 150,   appeal: 0.08 },
      { id: 'balloons', name: 'Balloons',      icon: '🎈', level: 3,  cost: 300,   appeal: 0.1 },
      { id: 'lights',   name: 'Fairy Lights',  icon: '💡', level: 5,  cost: 700,   appeal: 0.12 },
      { id: 'teddy',    name: 'Giant Teddy',   icon: '🧸', level: 7,  cost: 1500,  appeal: 0.15 },
      { id: 'flowers',  name: 'Flower Arch',   icon: '🌸', level: 9,  cost: 4000,  appeal: 0.2 },
      { id: 'disco',    name: 'Disco Ball',    icon: '🪩', level: 11, cost: 9000,  appeal: 0.25 },
      { id: 'fountain', name: 'Fountain',      icon: '⛲', level: 14, cost: 25000, appeal: 0.3 },
      { id: 'statue',   name: 'Golden Statue', icon: '🗽', level: 17, cost: 70000, appeal: 0.4 },
    ],
    FLOORS: ['#fff7fb', '#f3f0ff', '#effbf5', '#fff8e8', '#eef7ff', '#fdeef0'],

    // Things for your avatar (bought once, wear any time)
    OUTFITS: [
      { id: 'bow',     slot: 'hat', name: 'Cute Bow',     icon: '🎀', level: 1,  cost: 50 },
      { id: 'cap',     slot: 'hat', name: 'Ball Cap',     icon: '🧢', level: 2,  cost: 120 },
      { id: 'flower',  slot: 'hat', name: 'Flower Crown', icon: '🌼', level: 3,  cost: 250 },
      { id: 'sunhat',  slot: 'hat', name: 'Sun Hat',      icon: '👒', level: 5,  cost: 500 },
      { id: 'tophat',  slot: 'hat', name: 'Top Hat',      icon: '🎩', level: 8,  cost: 1500 },
      { id: 'crown',   slot: 'hat', name: 'Royal Crown',  icon: '👑', level: 15, cost: 30000 },
      { id: 'puppy',   slot: 'pet', name: 'Puppy',        icon: '🐶', level: 4,  cost: 800 },
      { id: 'kitten',  slot: 'pet', name: 'Kitten',       icon: '🐱', level: 6,  cost: 1200 },
      { id: 'bunny',   slot: 'pet', name: 'Bunny',        icon: '🐰', level: 9,  cost: 3000 },
      { id: 'unicorn', slot: 'pet', name: 'Baby Unicorn', icon: '🦄', level: 16, cost: 40000 },
    ],

    // Badges: earned automatically, each pays a bonus
    BADGES: [
      { id: 'firstsale', icon: '🛒', name: 'First Sale!',       desc: 'Sell your first item',          stat: 'sold',    goal: 1,      reward: 25 },
      { id: 'sold100',   icon: '📈', name: 'Busy Shop',         desc: 'Sell 100 items',                stat: 'sold',    goal: 100,    reward: 200 },
      { id: 'sold1000',  icon: '🏆', name: 'Shopkeeper Star',   desc: 'Sell 1,000 items',              stat: 'sold',    goal: 1000,   reward: 2500 },
      { id: 'earn1k',    icon: '💵', name: 'Thousandaire',      desc: 'Earn $1,000 total',             stat: 'earned',  goal: 1000,   reward: 100 },
      { id: 'earn100k',  icon: '💰', name: 'Big Money',         desc: 'Earn $100,000 total',           stat: 'earned',  goal: 100000, reward: 5000 },
      { id: 'wish10',    icon: '💭', name: 'Wish Granter',      desc: 'Grant 10 shopper wishes',       stat: 'wishes',  goal: 10,     reward: 300 },
      { id: 'vip5',      icon: '🤩', name: 'VIP Favorite',      desc: 'Serve 5 VIP shoppers',          stat: 'vips',    goal: 5,      reward: 500 },
      { id: 'rungup50',  icon: '🧾', name: 'Speedy Cashier',    desc: 'Ring up 50 customers yourself', stat: 'rungup',  goal: 50,     reward: 300 },
      { id: 'helper',    icon: '🤝', name: 'Good Friend',       desc: 'Help at a friend\'s store 10 times', stat: 'helped', goal: 10, reward: 300 },
      { id: 'hire1',     icon: '👩‍💼', name: 'The Boss',          desc: 'Hire your first worker',        stat: 'hired',   goal: 1,      reward: 100 },
      { id: 'decor3',    icon: '🎨', name: 'Interior Designer', desc: 'Buy 3 decorations',             stat: 'decor',   goal: 3,      reward: 400 },
      { id: 'stores3',   icon: '🏙️', name: 'Business Empire',   desc: 'Own 3 stores',                  stat: 'stores',  goal: 3,      reward: 10000 },
      { id: 'lvl10',     icon: '⭐', name: 'Rising Star',       desc: 'Reach level 10',                stat: 'level',   goal: 10,     reward: 1000 },
      { id: 'lvl20',     icon: '🌟', name: 'Legend',            desc: 'Reach level 20',                stat: 'level',   goal: 20,     reward: 20000 },
    ],

    CHAT: ['Hi! 👋', 'Nice shop! 😍', 'Help me restock! 📦', 'Come visit my store!', 'Level up! 🎉', 'LOL 😂', 'Thanks! 💖', 'Bye! 👋'],
    COLORS: ['#ff6fb5', '#7d6bff', '#33c3a1', '#ff9f43', '#4aa8ff', '#e84393'],
  };

  // XP needed to go from level L to L+1
  CONFIG.xpForLevel = (L) => Math.floor(90 * Math.pow(L, 1.95));

  CONFIG.productById = {};
  for (const p of CONFIG.PRODUCTS) CONFIG.productById[p.id] = p;
  CONFIG.decorById = {};
  for (const d of CONFIG.DECOR) CONFIG.decorById[d.id] = d;
  CONFIG.outfitById = {};
  for (const o of CONFIG.OUTFITS) CONFIG.outfitById[o.id] = o;

  // Where lot number i sits in the world. Lots 0-5 face down from the north, 6-11 face up from the south.
  CONFIG.WORLD_W = CONFIG.MARGIN * 2 + 6 * CONFIG.LOT_W + 5 * CONFIG.LOT_GAP;
  CONFIG.lotRect = (i) => {
    const col = i % 6;
    const north = i < 6;
    const x = CONFIG.MARGIN + col * (CONFIG.LOT_W + CONFIG.LOT_GAP);
    const y = north ? CONFIG.NORTH_TOP : CONFIG.SOUTH_TOP;
    return { x, y, w: CONFIG.LOT_W, h: CONFIG.LOT_H, north };
  };

  // Layout of a store building inside its lot, for a given size tier.
  // "d" is depth measured from the door (0) to the back wall.
  CONFIG.storeLayout = (lotIndex, tierIndex) => {
    const lot = CONFIG.lotRect(lotIndex);
    const t = CONFIG.TIERS[tierIndex];
    const left = lot.x + (lot.w - t.w) / 2;
    const frontY = lot.north ? lot.y + lot.h : lot.y;   // edge touching the sidewalk
    const dir = lot.north ? -1 : 1;                       // which way "deeper" goes
    const P = (lx, d) => ({ x: left + lx, y: frontY + dir * d });
    const rect = { x: left, y: lot.north ? frontY - t.h : frontY, w: t.w, h: t.h };

    const shelves = [];
    const cols = Math.max(1, Math.floor((t.w - 20) / 75));
    const rows = Math.ceil(t.shelves / cols);
    const dStart = 85, dEnd = t.h - 50;
    for (let i = 0; i < t.shelves; i++) {
      const r = Math.floor(i / cols), c = i % cols;
      const lx = (t.w / (cols + 1)) * (c + 1);
      const d = rows === 1 ? (dStart + dEnd) / 2 : dStart + (dEnd - dStart) * (r / (rows - 1));
      shelves.push(P(lx, d));
    }
    return {
      rect,
      door: P(t.w / 2, 0),
      outside: P(t.w / 2, -30),               // sidewalk spot in front of the door
      register: P(t.w - 40, 40),
      cashierSpot: P(t.w - 40, 62),
      queueSpot: (i) => P(t.w - 40 - i * 26, 18),
      stockroom: P(32, t.h - 26),
      decorSpots: [P(14, 100), P(t.w - 14, 100), P(14, t.h - 60), P(t.w - 14, t.h - 30),
        P(t.w * 0.55, t.h - 14), P(t.w - 14, (100 + t.h - 30) / 2), P(t.w * 0.8, t.h - 14), P(14, (100 + t.h - 60) / 2)],
      idleSpot: P(70, t.h - 26),
      shelves,
      dir,
    };
  };

  CONFIG.SIDEWALK_Y = { north: 370, south: 530 };

  if (typeof module !== 'undefined' && module.exports) module.exports = CONFIG;
  else root.CONFIG = CONFIG;
})(this);
