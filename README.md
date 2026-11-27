# 🛍️ ShopStreet

A multiplayer shop-building game for friends. Claim a lot on a shared street,
stock shelves with makeup, squishies and clothes, ring up NPC shoppers, hire
workers, level up, grow your store and open up to 3 locations.

## Play locally
```
npm install
npm start
```
Open http://localhost:3000. Open a second tab to play as a second friend.

## How it's built
- `server/index.js` – web server + Socket.IO connections, one room per street code
- `server/game.js` – the game rules: NPC shoppers, sales, workers, leveling
- `shared/config.js` – products, prices, store sizes, unlock levels (edit to rebalance!)
- `public/` – the browser game (drawing, controls, store menu)

Progress resets when the server restarts (no database yet).
