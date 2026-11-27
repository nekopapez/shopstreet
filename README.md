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

## Features
- Private streets (4-letter code), up to 12 stores and 12 players
- 21 products (makeup, squishies, clothes) that unlock as you level up
- NPC shoppers with wishes, VIPs, star ratings, trending categories and rush hours
- Workers (cashier, stockers), training, auto-order
- 5 store sizes, up to 3 stores per player, decorations and floor colors
- Closet with hats and pets, 14 badges with cash rewards, quick-chat, sound effects

## Testing tip
Start with `SS_DEV=1 npm start` to enable a hidden test helper that gives
money and XP (call `ssDebug.socket.emit('dev')` on a page opened with `?debug`).
Never set `SS_DEV` on the live server.

Progress resets when the server restarts (no database yet).
