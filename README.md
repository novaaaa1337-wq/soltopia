# Grow

A multiplayer sandbox game in the style of Growtopia, where you sign in with a Solana wallet. The currency is the **Solana Lock (SLOCK)**: you buy them with gems (2,000 gems each) and spend them in the store.

## Run

```
npm install
npm start            # http://localhost:5173
```

| Env var | Default | Meaning |
|---|---|---|
| `PORT` | 5173 | |

Saves go to `data/` (accounts, worlds, market, sign-in tokens).

## Sign-in
- **Connect a wallet:** Phantom, Solflare, Backpack, OKX, Coinbase, Trust, Magic Eden and any other Wallet Standard wallet are found automatically. Older wallets are found through their browser objects.
- **Create me a wallet:** makes a real Solana keypair in the browser (tweetnacl). Export it anytime from **🔑 Wallet**: reveal or copy the base58 private key, or download a Solana CLI `.json` keypair. Import it into Phantom, Solflare or Backpack with "Import private key".
- **Sign:** the player signs a free one-time message. The server checks the signature, so no transaction is sent. A new wallet then picks a permanent username, and a known wallet goes straight in. A 7-day token means refreshing doesn't need another signature.

## Controls
A/D move, W/Space/Up jump (twice with Angel Wings, hold to glide), S drops through platforms. Click to punch (Fist, clothing or tool in hand) or place the selected item. 1-9 selects, the mouse wheel zooms, B backpack, M market, L almanac, Enter chat. Respawn is in the Menu, or type `/respawn`.

**On a phone or tablet:** slide your thumb on the left pad to move, pull it down to drop through platforms. Pinch with two fingers to zoom. Right side: jump, and Use, which works on whatever is in front of you (hold the pad down to dig below). Or just tap blocks. The Move button in the backpack rearranges slots. Add the page to your home screen to play full screen.

## Gameplay
- **Tutorial:** new players are offered a two-minute, hands-on tour they can skip at any point. Menu → Tutorial starts it again.
- **Players:** hold the Wrench and click the wrench beside someone's name to see their profile.
- **Your world, your rules:** the owner of a locked world can use `/kick name`, `/ban name minutes`, `/unban name` (or `all`) and `/bans`, or the buttons in a player's profile. Bans last an hour unless you say otherwise, and end if the lock is taken down.
- **Worlds:** the menu shows a picture of every world, grouped into busy, yours, recently visited and popular. Type a name to search, join or create one. Placing a Solana Lock makes it yours.
- **Breaking:** blocks drop gems, seeds or themselves. Walk over drops to collect them.
- **Splicing:** plant a seed, then plant a *different* seed on it while it is still growing. If they match, the tree becomes a hybrid. A tree takes one splice, before it is fully grown. The almanac tracks what you have found; first discoveries give double XP. Recipes live in `public/items.js`.
- **Market:** list items for Solana Locks. Listed items are held by the server, so they sell while you are offline. Proceeds wait until you collect them. 12 listings per player.
- **Friends:** add someone from their profile, the Friends window or `/friend name`. You can see who is online, which world they are in, and join them. Private mode hides your own world from everyone who isn't in it.
- **Leaving:** stand in the door and punch yourself (Fist selected), or use the Menu.
- **Trading, chat, levels, death:** `/help` in chat lists the commands.
- **Day and night:** a day lasts 12 minutes. Torches, lanterns, glowcaps and lava light their surroundings.

## Code
| File | What it does |
|---|---|
| `server.js` | Accounts, worlds, trades, chat |
| `market.js` | Marketplace |
| `public/items.js`, `public/worldgen.js` | Items, recipes and world generation, shared by server and client |
| `public/art.js` | Generated textures, sprites, trees, characters |
| `public/scene.js` | Terrain chunks, lighting, sky, draw loop |
| `public/game.js`, `ui.js`, `wallet.js`, `sound.js` | Movement and networking, panels, sign-in, sound |

## Before a real launch
- Move saves from JSON files to a database.
- The server trusts player positions, so add speed and position checks against teleport cheats.
- Built-in wallets live in browser storage, so players must back up their key. Losing it loses the account.
