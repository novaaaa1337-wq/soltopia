// Grow game server: static files + WebSocket game state (wallet sign-in, worlds, inventories, trades, chat).
const http = require('http');
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { WebSocketServer } = require('ws');
const SG = require('./public/items.js');
const { genWorld } = require('./public/worldgen.js');
const createMarket = require('./market.js');
const { ITEMS, SLOCK, DSLOCK, SEED, W, H, TS, MAX_STACK, BASE_SLOTS } = SG;
const MAX_SLOTS = 400;

const PORT = +process.env.PORT || 5173;
const CONFIG = {};

// ---------------- persistence ----------------
const DATA = path.join(__dirname, 'data');
fs.mkdirSync(path.join(DATA, 'worlds'), { recursive: true });
const readJSON = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const writeJSON = (f, v) => { fs.writeFileSync(f + '.tmp', JSON.stringify(v)); fs.renameSync(f + '.tmp', f); };
const accounts = Object.setPrototypeOf(readJSON(path.join(DATA, 'accounts.json'), {}), null);   // no prototype, so a name like __proto__ is just a name
const worlds = new Map();          // name -> loaded world
const sessions = new Set();
let accountsDirty = false;

// Accounts and the marketplace move items between each other, so they are always written together.
function saveEcon() {
  writeJSON(path.join(DATA, 'accounts.json'), accounts);
  writeJSON(path.join(DATA, 'market.json'), market.data);
}
function saveAll() {
  saveEcon();
  for (const w of worlds.values()) saveWorld(w);
  accountsDirty = false;
}
function saveWorld(w) {
  const { players, dmg, ...rest } = w;
  writeJSON(path.join(DATA, 'worlds', w.name + '.json'), rest);
  indexWorld(w);
}
setInterval(() => { if (accountsDirty) saveAll(); else for (const w of worlds.values()) if (w.dirty) { saveWorld(w); w.dirty = false; } }, 10000);
for (const sig of ['SIGINT', 'SIGTERM']) process.on(sig, () => { for (const s of sessions) endPlay(s); saveAll(); process.exit(0); });   // hosts stop the process with SIGTERM on redeploy

// ---------------- world gen ----------------
const rand = (a, b) => a + Math.floor(Math.random() * (b - a + 1));
// Worlds saved before doors stood on bedrock get it when they are next opened.
function bedrockUnderDoors(w) {
  for (let i = 0; i + W < w.fg.length; i++) {
    const u = i + W;
    if (w.fg[i] !== 8 || w.fg[u] === 4) continue;
    if (ITEMS[w.fg[u]]?.type === 'lock') {               // keep the owner's lock: move it to the nearest free tile
      let to = -1, best = Infinity;
      for (let j = 0; j < w.fg.length; j++) {
        const d = Math.abs(j % W - u % W) + Math.abs(Math.floor(j / W) - Math.floor(u / W));
        if (!w.fg[j] && !w.trees[j] && d < best) { best = d; to = j; }
      }
      if (to < 0) continue;
      w.fg[to] = w.fg[u];
    }
    w.fg[u] = 4; delete w.trees[u]; w.dirty = true;
  }
}
function getWorld(name) {
  let w = worlds.get(name);
  if (w) return w;
  w = readJSON(path.join(DATA, 'worlds', name + '.json'), null) || genWorld(name);
  w.players = new Set(); w.dmg = {};
  bedrockUnderDoors(w);
  worlds.set(name, w);
  return w;
}

// ---------------- helpers ----------------
const send = (s, o) => { if (s.ws.readyState === 1) s.ws.send(JSON.stringify(o)); };
const bcast = (w, o, except) => { const m = JSON.stringify(o); for (const s of w.players) if (s !== except && s.ws.readyState === 1) s.ws.send(m); };
const msg = (s, text) => send(s, { t: 'msg', text });
const pub = (s) => ({ name: s.name, x: s.x, y: s.y, vx: 0, f: s.f, g: true, worn: s.acc.worn, level: s.acc.level });
function sendInv(s) {
  const a = s.acc;
  send(s, { t: 'inv', inv: a.inv, gems: a.gems, worn: a.worn, wallet: a.wallet || null, level: a.level, xp: a.xp, need: xpNeed(a.level), slots: a.slots, upCost: upgradeCost(a), layout: a.layout || [], recipes: a.recipes || [] });
}

// ---------------- levels ----------------
const xpNeed = (lvl) => Math.floor(40 * Math.pow(lvl, 1.6));
function migrate(acc) {
  acc.level ??= 1; acc.xp ??= 0; acc.created ??= Date.now(); acc.slots ??= BASE_SLOTS; acc.proceeds ??= 0; acc.recipes ??= []; acc.friends ??= []; acc.asks ??= [];
  acc.stats = { broken: 0, harvested: 0, planted: 0, spliced: 0, trades: 0, sold: 0, ...(acc.stats || {}) };
}
function stat(s, key, n = 1) { s.acc.stats[key] += n; accountsDirty = true; }
function addXp(s, n) {
  const a = s.acc;
  if (a.level >= 125) return;
  a.xp += n;
  let up = false;
  while (a.xp >= xpNeed(a.level) && a.level < 125) { a.xp -= xpNeed(a.level); a.level++; up = true; }
  accountsDirty = true;
  if (up && s.world) {
    bcast(s.world, { t: 'levelup', name: s.name, level: a.level });
    bcast(s.world, { t: 'chat', from: '', text: `${s.name} is now level ${a.level}.` });
  }
  sendInv(s);
}
function addItem(acc, id, n) { acc.inv[id] = (acc.inv[id] || 0) + n; if (acc.inv[id] <= 0) delete acc.inv[id]; accountsDirty = true; }
function fixWorn(s) {  // unequip anything no longer owned
  let changed = false;
  for (const [slot, id] of Object.entries(s.acc.worn)) if (!s.acc.inv[id]) { delete s.acc.worn[slot]; changed = true; }
  if (changed && s.world) bcast(s.world, { t: 'pwear', name: s.name, worn: s.acc.worn });
}
const isLockId = (id) => id === SLOCK || id === DSLOCK;
const usedSlots = (inv) => Object.keys(inv).filter((k) => inv[k] > 0).length;
// Would the backpack still be valid after taking `remove` out and putting `add` in?
function fits(acc, add, remove = {}) {
  const inv = { ...acc.inv };
  for (const [id, n] of Object.entries(remove)) { inv[id] = (inv[id] || 0) - n; if (inv[id] <= 0) delete inv[id]; }
  for (const [id, n] of Object.entries(add)) { inv[id] = (inv[id] || 0) + n; if (!isLockId(+id) && inv[id] > MAX_STACK) return false; }
  return usedSlots(inv) <= acc.slots;
}
function room(acc, id) {
  if (acc.inv[id]) return isLockId(id) ? Infinity : Math.max(0, MAX_STACK - acc.inv[id]);
  return usedSlots(acc.inv) < acc.slots ? (isLockId(id) ? Infinity : MAX_STACK) : 0;
}
const upgradeCost = (acc) => (acc.slots - BASE_SLOTS) / 10 + 1;   // in Solana Locks
const slockTotal = (acc) => (acc.inv[SLOCK] || 0) + (acc.inv[DSLOCK] || 0) * 100;
function spendSlock(acc, n) {
  if (slockTotal(acc) < n) return false;
  while ((acc.inv[SLOCK] || 0) < n) { addItem(acc, DSLOCK, -1); addItem(acc, SLOCK, 100); }
  addItem(acc, SLOCK, -n); return true;
}
function tileUpdate(w, i) { w.dirty = true; bcast(w, { t: 'tile', i, fg: w.fg[i], bg: w.bg[i], tree: w.trees[i] || null }); }
function inRange(s, tx, ty) { return Math.hypot((tx + .5) * TS - (s.x + 10), (ty + .5) * TS - (s.y + 15)) <= 6 * TS; }
function canEdit(s, w) { return !w.owner || w.owner === s.name; }
function overlapsPlayer(w, tx, ty) {
  for (const p of w.players) if (p.x < tx * TS + TS && p.x + 20 > tx * TS && p.y < ty * TS + TS && p.y + 30 > ty * TS) return true;
  return false;
}

function spawnDrop(w, x, y, item, n, owner) {
  const id = w.nextDrop++;
  const d = { id, x: x + rand(-6, 6), y: y + rand(-4, 4), item, n };
  if (owner) d.noPick = { name: owner, until: Date.now() + 1500 };
  w.drops[id] = d; w.dirty = true;
  bcast(w, { t: 'drop_add', d });
}
function spawnGems(w, x, y, total) {
  while (total > 0) { const v = total >= 10 ? 10 : total >= 5 ? 5 : 1; spawnDrop(w, x, y, 'gem', v); total -= v; }
}
function tryPickups(s) {
  const w = s.world, cx = s.x + 10, cy = s.y + 15, now = Date.now();
  for (const d of Object.values(w.drops)) {
    if (Math.abs(d.x - cx) > 22 || Math.abs(d.y - cy) > 26) continue;
    if (d.noPick && d.noPick.name === s.name && d.noPick.until > now) continue;
    let take = d.n;
    if (d.item === 'gem') s.acc.gems += d.n;
    else {
      take = Math.min(d.n, room(s.acc, d.item));
      if (!take) {
        if (now - (s.fullMsg || 0) > 4000) { s.fullMsg = now; msg(s, 'Your backpack is full.'); }
        continue;
      }
      addItem(s.acc, d.item, take);
    }
    accountsDirty = true; w.dirty = true;
    if (take < d.n) { d.n -= take; bcast(w, { t: 'drop_upd', id: d.id, n: d.n, by: s.name, item: d.item, taken: take }); }
    else { delete w.drops[d.id]; bcast(w, { t: 'drop_del', id: d.id, by: s.name, item: d.item, n: d.n }); }
    sendInv(s);
  }
}

// ---------------- world actions ----------------
function punch(s, tx, ty, toolId = 0) {
  const w = s.world, now = Date.now();
  if (!w || tx < 0 || ty < 0 || tx >= W || ty >= H || !inRange(s, tx, ty)) return;
  if (now - s.lastHit < 150) return;
  s.lastHit = now;
  bcast(w, { t: 'punch', name: s.name, x: tx, y: ty });
  const i = ty * W + tx, tree = w.trees[i], f = w.fg[i], b = w.bg[i];
  if (!tree && !f && !b) return;
  if (!canEdit(s, w)) return msg(s, `This world belongs to ${w.owner}.`);

  const tool = ITEMS[toolId]?.type === 'wear' && s.acc.inv[toolId] ? ITEMS[toolId].power || 0 : 0;   // a held sword/pickaxe counts too
  const power = Math.max(1, ITEMS[s.acc.worn.hand]?.power || 0, tool);
  const d = w.dmg[i] && now - w.dmg[i].t < 5000 ? w.dmg[i] : (w.dmg[i] = { h: 0 });
  d.t = now;
  const cx = tx * TS + 16, cy = ty * TS + 16;

  if (tree) {
    if (now - tree.t >= SG.growMs(tree.s)) {
      spawnDrop(w, cx, cy, tree.s, rand(1, 4));
      if (Math.random() < .3) spawnDrop(w, cx, cy, SEED + tree.s, 1);
      spawnGems(w, cx, cy, rand(1, (ITEMS[tree.s].gems || 1) * 2));
      delete w.trees[i]; delete w.dmg[i];
      stat(s, 'harvested'); addXp(s, ITEMS[tree.s].rarity * 2 + 1);
      bcast(w, { t: 'hit', i, h: 0, hp: 1, broke: true, col: ITEMS[tree.s].col });
      return tileUpdate(w, i);
    }
    d.h += power;
    const broke = d.h >= 3;
    bcast(w, { t: 'hit', i, h: d.h, hp: 3, broke, col: '#6b4423' });
    if (broke) { delete w.trees[i]; delete w.dmg[i]; tileUpdate(w, i); }
    return;
  }

  const layer = f ? 'fg' : 'bg', id = f || b, it = ITEMS[id];
  if (it.hp === Infinity) return bcast(w, { t: 'hit', i, h: 0, hp: 1, strong: true });
  d.h += power;
  const broke = d.h >= it.hp;
  bcast(w, { t: 'hit', i, h: d.h, hp: it.hp, broke, col: it.col });
  if (!broke) return;
  w[layer][i] = 0; delete w.dmg[i];
  if (it.type === 'lock') {
    w.owner = null; w.bans = {}; addItem(s.acc, id, 1); sendInv(s);
    bcast(w, { t: 'owner', owner: null });
    bcast(w, { t: 'chat', from: '', text: `${s.name} took the lock down. Anyone can build here now.` });
  } else {
    const r = Math.random();
    if (it.rarity && r < .25) spawnDrop(w, cx, cy, SEED + id, 1);
    else if (r < .45) spawnDrop(w, cx, cy, id, 1);
    if (it.gems && Math.random() < .75) spawnGems(w, cx, cy, rand(1, it.gems));
    stat(s, 'broken'); addXp(s, it.rarity || 1);
  }
  tileUpdate(w, i);
}

function place(s, tx, ty, id) {
  const w = s.world;
  if (!w || tx < 0 || ty < 0 || tx >= W || ty >= H || !inRange(s, tx, ty)) return;
  if (!(s.acc.inv[id] > 0)) return;
  if (!canEdit(s, w)) return msg(s, `This world belongs to ${w.owner}.`);
  const it = ITEMS[id], i = ty * W + tx;
  if (!it) return;

  if (it.type === 'seed') {
    const tree = w.trees[i];
    if (tree) {
      // Two seeds make a hybrid. A tree takes one graft in its life, and only while it is still growing.
      const res = SG.splice(tree.s, it.of);
      if (tree.from) return msg(s, 'This tree has already been spliced.');
      if (Date.now() - tree.t >= SG.growMs(tree.s)) return msg(s, 'Too late to splice. This tree is fully grown.');
      if (!res) return msg(s, `${ITEMS[tree.s].name} and ${it.name.replace(/ Seed$/, '')} won't take to each other.`);
      const key = SG.recipeKey(tree.s, it.of), first = !s.acc.recipes.includes(key);
      w.trees[i] = { s: res, t: Date.now(), from: [tree.s, it.of] };
      if (first) s.acc.recipes.push(key);
      stat(s, 'spliced'); addXp(s, ITEMS[res].rarity * (first ? 6 : 3));
      bcast(w, { t: 'spliced', i, by: s.name, res, from: [tree.s, it.of], first });
    } else {
      if (w.fg[i]) return;
      const below = w.fg[i + W];
      if (ty + 1 >= H || !(SG.isSolid(below) || SG.isPlatform(below))) return msg(s, 'Seeds need a block underneath.');
      w.trees[i] = { s: it.of, t: Date.now() };
      stat(s, 'planted'); addXp(s, 1);
    }
  } else if (it.type === 'bg') {
    if (w.bg[i]) return;
    w.bg[i] = id;
  } else if (it.type === 'block' || it.type === 'platform' || it.type === 'lock' || it.type === 'spikes' || it.type === 'deco') {
    if (w.fg[i] || w.trees[i]) return;
    if (it.type !== 'platform' && it.type !== 'deco' && overlapsPlayer(w, tx, ty)) return;
    if (it.type === 'lock') {
      if (w.owner) return msg(s, 'This world already has a lock.');
      w.owner = s.name;
      bcast(w, { t: 'owner', owner: s.name });
      bcast(w, { t: 'chat', from: '', text: `${s.name} locked this world.` });
    }
    w.fg[i] = id;
  } else return;

  addItem(s.acc, id, -1); fixWorn(s); sendInv(s);
  tileUpdate(w, i);
}

// ---------------- kicking and banning ----------------
const BAN_MINUTES = 60, BAN_MAX = 60 * 24 * 30;
function banLeft(w, name) {                              // minutes left on a ban, or 0
  const key = name.toLowerCase(), until = w.bans && Object.hasOwn(w.bans, key) ? w.bans[key] : 0; if (!until) return 0;
  if (until <= Date.now()) { delete w.bans[key]; w.dirty = true; return 0; }
  return w.owner === name ? 0 : Math.ceil((until - Date.now()) / 60000);
}
function moderate(s, act, to, minutes) {
  const w = s.world, sys = (t) => send(s, { t: 'chat', kind: 'sys', text: t }), who = String(to || '').trim(), key = who.toLowerCase();
  if (!w) return;
  if (w.owner !== s.name) return sys(w.owner ? `Only ${w.owner} can do that here.` : 'Lock this world first. Only its owner can do that.');
  w.bans ||= {};
  if (act === 'bans') { const l = Object.keys(w.bans).map((k) => [accounts[k]?.name || k, banLeft(w, accounts[k]?.name || k)]).filter((x) => x[1]); return sys(l.length ? `Banned here: ${l.map(([n, m]) => `${n} (${m} min left)`).join(', ')}` : 'Nobody is banned from this world.'); }
  if (act === 'unban' && key === 'all') { w.bans = {}; w.dirty = true; return sys('All bans lifted.'); }
  if (!who) return sys(act === 'ban' ? 'Usage: /ban name minutes (60 if you leave the minutes out)' : `Usage: /${act} name`);
  const acc = Object.hasOwn(accounts, key) ? accounts[key] : null; if (!acc) return sys(`There is no player called ${who}.`);
  if (act === 'unban') { if (!banLeft(w, acc.name)) return sys(`${acc.name} isn't banned.`); delete w.bans[key]; w.dirty = true; return sys(`${acc.name} can come back in.`); }
  if (acc === s.acc) return sys(`You can't ${act} yourself.`);
  const o = [...w.players].find((p) => p.acc === acc); if (act === 'kick' && !o) return sys(`${acc.name} isn't here.`);
  let mins = BAN_MINUTES;
  if (act === 'ban') { if (minutes) { mins = Math.floor(+minutes); if (!(mins >= 1)) return sys('Give the minutes as a number, like /ban name 30.'); mins = Math.min(BAN_MAX, mins); } w.bans[key] = Date.now() + mins * 60000; w.dirty = true; }
  if (o) { leaveWorld(o); send(o, { t: 'worlds', worlds: worldList(o) }); msg(o, act === 'ban' ? `${s.name} banned you from ${w.name} for ${mins} minute${mins > 1 ? 's' : ''}.` : `${s.name} kicked you out of ${w.name}.`); }
  bcast(w, { t: 'chat', from: '', text: act === 'ban' ? `${s.name} banned ${acc.name} for ${mins} minute${mins > 1 ? 's' : ''}.` : `${s.name} kicked ${acc.name} out.` });
}

// ---------------- worlds ----------------
function joinWorld(s, rawName) {
  const name = cleanWorld(rawName);
  if (!name) return msg(s, 'World names use letters and numbers only.');
  if (index.has(name) || worlds.has(name)) {
    const w = getWorld(name), left = banLeft(w, s.name);
    if (left) { if (!w.players.size) worlds.delete(name); return msg(s, `${w.owner || 'The owner'} banned you from ${name}. You can come back in ${left} minute${left > 1 ? 's' : ''}.`); }
  }
  leaveWorld(s);
  const w = getWorld(name);
  s.world = w;
  s.x = w.door.x * TS + 6; s.y = w.door.y * TS + 2; s.f = 1;
  w.players.add(s);
  const been = s.acc.recent ||= [];
  if (been[0] !== name) { w.visits = (w.visits || 0) + 1; s.acc.recent = [name, ...been.filter((n) => n !== name)].slice(0, 12); accountsDirty = true; }
  w.seen = Date.now(); w.dirty = true; indexWorld(w);
  send(s, {
    t: 'world', name: w.name, fg: w.fg, bg: w.bg, trees: w.trees, drops: w.drops, owner: w.owner,
    door: w.door, now: Date.now(), players: [...w.players].filter(p => p !== s).map(pub),
  });
  bcast(w, { t: 'pjoin', p: pub(s) }, s);
  bcast(w, { t: 'chat', kind: 'enter', text: `${s.name} came in.` }, s);
}
function leaveWorld(s) {
  const w = s.world;
  if (!w) return;
  endTrade(s, `${s.name} left the world.`);
  w.players.delete(s); s.world = null;
  bcast(w, { t: 'pleave', name: s.name });
  bcast(w, { t: 'chat', kind: 'enter', text: `${s.name} left.` });
  if (!w.players.size) { saveWorld(w); worlds.delete(w.name); }
}
// The world browser. Every world has a small entry here, so listing them never means opening their files.
const PW = 20, PH = 13;                                  // a preview is the tiles around the door
const index = new Map();                                 // name -> { owner, visits, seen, pv }
function indexWorld(w) {
  const x0 = Math.max(0, Math.min(W - PW, w.door.x - PW / 2)), y0 = Math.max(0, Math.min(H - PH, w.door.y - 7)), trees = [];
  let fg = '', bg = '';
  for (let y = y0; y < y0 + PH; y++) for (let x = x0; x < x0 + PW; x++) {
    const i = y * W + x, t = w.trees[i];
    fg += String.fromCharCode(48 + w.fg[i]); bg += String.fromCharCode(48 + w.bg[i]);
    if (t) trees.push([x - x0, y - y0, t.s, t.t]);
  }
  index.set(w.name, { owner: w.owner, visits: w.visits || 0, seen: w.seen || 0, pv: { fg, bg, trees } });
}
for (const f of fs.readdirSync(path.join(DATA, 'worlds'))) if (f.endsWith('.json')) {
  const w = readJSON(path.join(DATA, 'worlds', f), null);
  if (w?.door) { bedrockUnderDoors(w); indexWorld(w); }
}
const ownerOf = (n) => { const w = worlds.get(n); return (w ? w.owner : index.get(n).owner) || null; };
const cleanWorld = (v) => String(v || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 16);
// `lite` leaves the previews out, for the regular refresh while the menu is open.
function worldList(s, q = '', lite = false) {
  const here = (n) => worlds.get(n)?.players.size || 0;
  const card = (n) => ({ name: n, players: here(n), owner: ownerOf(n), ...(lite ? {} : { pv: index.get(n).pv }) });
  const busiest = (a, b) => here(b) - here(a) || index.get(b).visits - index.get(a).visits || index.get(b).seen - index.get(a).seen;
  const all = [...index.keys()], out = { q, online: [...sessions].filter((o) => o.acc).length };
  if (q) {
    out.found = all.filter((n) => n.includes(q)).sort((a, b) => (b === q) - (a === q) || b.startsWith(q) - a.startsWith(q) || busiest(a, b)).slice(0, 30).map(card);
    return out;
  }
  const shown = new Set(), take = (names, n) => names.slice(0, n).map((x) => (shown.add(x), card(x)));
  out.yours = take(all.filter((n) => ownerOf(n) === s.name).sort(busiest), 40);
  out.busy = take(all.filter((n) => here(n) && !shown.has(n)).sort(busiest), 18);
  out.recent = take((s.acc.recent || []).filter((n) => index.has(n) && !shown.has(n)), 12);
  out.more = take(all.filter((n) => !shown.has(n)).sort(busiest), 24);
  return out;
}

// ---------------- trading ----------------
function tradeState(T) {
  for (const [k, s] of [[0, T.a], [1, T.b]]) {
    const o = 1 - k;
    send(s, { t: 'trade', with: (k ? T.a : T.b).name, mine: T.offer[k], theirs: T.offer[o], myAcc: T.acc[k], theirAcc: T.acc[o], v: T.v });
  }
}
function endTrade(s, reason) {
  const T = s.trade; if (!T) return;
  T.a.trade = T.b.trade = null;
  for (const p of [T.a, T.b]) send(p, { t: 'trade_end', reason });
}
function sanitizeOffer(acc, items) {
  const out = {}; let kinds = 0;
  for (const [k, v] of Object.entries(items || {})) {
    const id = +k, n = Math.floor(+v);
    if (!ITEMS[id] || id === 0 || !(n > 0) || n > (acc.inv[id] || 0)) continue;
    out[id] = n; if (++kinds >= 12) break;
  }
  return out;
}
function execTrade(T) {
  const accs = [T.a.acc, T.b.acc];
  for (let k = 0; k < 2; k++) for (const [id, n] of Object.entries(T.offer[k])) if ((accs[k].inv[id] || 0) < n) return false;
  if (!fits(accs[0], T.offer[1], T.offer[0]) || !fits(accs[1], T.offer[0], T.offer[1])) return false;
  for (let k = 0; k < 2; k++) for (const [id, n] of Object.entries(T.offer[k])) { addItem(accs[k], +id, -n); addItem(accs[1 - k], +id, n); }
  return true;
}

// ---------------- solana ----------------
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function b58decode(str) {
  let n = 0n;
  for (const c of str) { const v = B58.indexOf(c); if (v < 0) throw new Error('bad base58'); n = n * 58n + BigInt(v); }
  const bytes = [];
  while (n > 0n) { bytes.unshift(Number(n % 256n)); n /= 256n; }
  for (const c of str) { if (c === '1') bytes.unshift(0); else break; }
  return Buffer.from(bytes);
}
function verifyWalletSig(addr, message, sigBytes) {
  const pub = b58decode(addr);
  if (pub.length !== 32) return false;
  const key = crypto.createPublicKey({ key: { kty: 'OKP', crv: 'Ed25519', x: pub.toString('base64url') }, format: 'jwk' });
  return crypto.verify(null, Buffer.from(message), key, Buffer.from(sigBytes));
}
// ---------------- chat ----------------
function privateMsg(s, to, text) {
  const sys = (t) => send(s, { t: 'chat', kind: 'sys', text: t });
  if (!to || !text) return sys('Usage: /msg <name> <message>');
  const o = [...sessions].find((x) => x.acc && x.name.toLowerCase() === String(to).toLowerCase());
  if (!o) return sys(`${to} is not online.`);
  send(o, { t: 'chat', kind: 'pm_in', from: s.name, text }); o.lastPm = s.name;
  send(s, { t: 'chat', kind: 'pm_out', to: o.name, text });
}

// ---------------- friends ----------------
// acc.friends: account keys, kept on both sides. acc.asks: requests waiting for this player's answer.
const MAX_FRIENDS = 200, MAX_ASKS = 50;
const keyOf = (n) => String(n || '').trim().toLowerCase();
const sessionOf = (a) => [...sessions].find((o) => o.acc === a);
const relation = (me, a) => { const k = keyOf(a.name), mine = keyOf(me.name); return me === a ? 'me' : me.friends?.includes(k) ? 'friend' : me.asks?.includes(k) ? 'asked' : a.asks?.includes(mine) ? 'sent' : 'none'; };
// Where a player is, as far as `s` may know. Hidden players still show to people standing in the same world, who can see them anyway.
const whereFor = (s, a, o) => { const w = o?.world || null, shut = !!a.hide && a !== s.acc && !(w && w === s.world); return { world: shut ? null : w?.name || null, hidden: shut && !!o }; };
function sendFriends(s) {
  const mine = keyOf(s.name), row = (k) => { const a = accounts[k]; if (!a) return null; const o = sessionOf(a); return { name: a.name, level: a.level || 1, online: !!o, ...whereFor(s, a, o), seen: a.seen || 0 }; };
  send(s, { t: 'friends', hide: !!s.acc.hide, friends: s.acc.friends.map(row).filter(Boolean), asks: s.acc.asks.map(row).filter(Boolean), sent: Object.values(accounts).filter((a) => a.asks?.includes(mine)).map((a) => a.name) });
}
function friend(s, act, to) {
  const k = keyOf(to), mine = keyOf(s.name), a = accounts[k], me = s.acc; if (!k) return;
  if (!a) return msg(s, `There is no player called ${String(to).trim().slice(0, 16)}.`);
  if (a === me) return msg(s, "You can't befriend yourself.");
  migrate(a); const o = sessionOf(a), drop = (l, x) => { const i = l.indexOf(x); if (i >= 0) l.splice(i, 1); return i >= 0; }, rel = relation(me, a);
  if (act === 'add' && rel === 'asked') act = 'accept';           // they asked first, so this settles it
  if (act === 'add') {
    if (rel === 'friend') return msg(s, `You and ${a.name} are already friends.`);
    if (rel === 'sent') return msg(s, `${a.name} hasn't answered yet.`);
    if (Date.now() - (s.lastAsk || 0) < 1500) return msg(s, 'One request at a time, please.');
    if (me.friends.length >= MAX_FRIENDS) return msg(s, 'Your friends list is full.');
    if (a.asks.length >= MAX_ASKS) return msg(s, `${a.name} has too many requests waiting.`);
    s.lastAsk = Date.now(); a.asks.push(mine); msg(s, `Friend request sent to ${a.name}.`); if (o) send(o, { t: 'friend_ask', from: s.name });
  } else if (act === 'accept') {
    if (rel !== 'asked') return;
    if (me.friends.length >= MAX_FRIENDS || a.friends.length >= MAX_FRIENDS) return msg(s, `${me.friends.length >= MAX_FRIENDS ? 'Your' : `${a.name}'s`} friends list is full.`);
    drop(me.asks, k); drop(a.asks, mine); me.friends.push(k); a.friends.push(mine);
    msg(s, `You and ${a.name} are now friends.`); if (o) msg(o, `${s.name} accepted your friend request.`);
  } else if (act === 'decline') { if (!drop(me.asks, k)) return; }   // quietly: the other player isn't told
  else if (act === 'cancel') { if (!drop(a.asks, mine)) return; }
  else if (act === 'remove') { if (!drop(me.friends, k)) return; drop(a.friends, mine); msg(s, `${a.name} is no longer on your friends list.`); }
  else return;
  accountsDirty = true; sendFriends(s); if (o) sendFriends(o);
}

// ---------------- messages ----------------
const sessionTokens = readJSON(path.join(DATA, 'tokens.json'), {});   // token -> { wallet, exp }
const TOKEN_TTL = 7 * 24 * 3600 * 1000;
const NAME_RE = /^[A-Za-z0-9_]{3,16}$/;
const accountByWallet = (addr) => Object.values(accounts).find((a) => a.wallet === addr);
function saveTokens() {
  const now = Date.now();
  for (const [k, v] of Object.entries(sessionTokens)) if (v.exp < now) delete sessionTokens[k];
  writeJSON(path.join(DATA, 'tokens.json'), sessionTokens);
}
const market = createMarket({ store: readJSON(path.join(DATA, 'market.json'), {}), ITEMS, accounts, sessions, send, msg, isLockId, fits, addItem, fixWorn, sendInv, spendSlock, stat, migrate, saveEcon });

// Time played and last seen, for profiles.
function endPlay(s) { if (!s.acc || !s.since) return; s.acc.played = (s.acc.played || 0) + Date.now() - s.since; s.acc.seen = Date.now(); s.since = 0; accountsDirty = true; }
function startSession(s, acc, token) {
  migrate(acc);
  for (const o of sessions) if (o !== s && o.acc === acc) { send(o, { t: 'kicked' }); o.ws.close(); }
  if (!token) { token = crypto.randomBytes(32).toString('hex'); sessionTokens[token] = { wallet: acc.wallet, exp: Date.now() + TOKEN_TTL }; saveTokens(); }
  endPlay(s); s.since = Date.now(); s.name = acc.name; s.acc = acc; s.token = token; s.pendingWallet = null;
  send(s, { t: 'hello', name: acc.name, wallet: acc.wallet, token, config: CONFIG, worlds: worldList(s), tut: acc.tut ?? null });
  sendInv(s); market.purse(s); sendFriends(s);
  if (Date.now() - (acc.seen || 0) > 60000) for (const k of acc.friends) { const o = accounts[k] && sessionOf(accounts[k]); if (o) send(o, { t: 'chat', kind: 'sys', text: `Your friend ${acc.name} is online.` }); }
}

const handlers = {
  ...market.handlers,
  // 1) client asks for a message to sign with its wallet
  auth_nonce(s, m) {
    const addr = String(m.addr || '');
    try { if (b58decode(addr).length !== 32) throw 0; } catch { return send(s, { t: 'auth_fail', text: 'That is not a valid Solana address.' }); }
    s.authAddr = addr; s.authAt = Date.now();
    s.authMsg = `Sign in to Grow\n\nThis only proves you own this wallet. It costs nothing and sends no transaction.\n\nWallet: ${addr}\nNonce: ${crypto.randomBytes(12).toString('hex')}\nIssued: ${new Date().toISOString()}`;
    send(s, { t: 'auth_nonce', message: s.authMsg });
  },
  // 2) client returns the signature; existing wallets log straight in, new ones pick a name
  auth(s, m) {
    if (!s.authMsg || Date.now() - s.authAt > 5 * 60 * 1000) return send(s, { t: 'auth_fail', text: 'Sign-in expired, try again.' });
    let ok = false;
    try { ok = verifyWalletSig(s.authAddr, s.authMsg, m.sig); } catch {}
    s.authMsg = null;
    if (!ok) return send(s, { t: 'auth_fail', text: 'Signature check failed.' });
    const acc = accountByWallet(s.authAddr);
    if (acc) return startSession(s, acc);
    s.pendingWallet = s.authAddr;
    send(s, { t: 'need_name', wallet: s.authAddr });
  },
  // 3) first-time players choose a username
  register(s, m) {
    if (!s.pendingWallet) return send(s, { t: 'auth_fail', text: 'Connect your wallet first.' });
    const name = String(m.name || '').trim();
    if (!NAME_RE.test(name)) return send(s, { t: 'name_fail', text: 'Use 3–16 letters, numbers or _.' });
    if (accounts[name.toLowerCase()]) return send(s, { t: 'name_fail', text: 'That name is taken.' });
    if (accountByWallet(s.pendingWallet)) return startSession(s, accountByWallet(s.pendingWallet));
    const acc = accounts[name.toLowerCase()] = { name, wallet: s.pendingWallet, inv: { 1: 20, 1001: 3, 1005: 2, 20: 10 }, gems: 0, worn: {}, created: Date.now(), tut: 0 };
    accountsDirty = true; saveAll();
    startSession(s, acc);
  },
  resume(s, m) {
    const t = sessionTokens[String(m.token || '')];
    const acc = t && t.exp > Date.now() && accountByWallet(t.wallet);
    if (!acc) return send(s, { t: 'resume_fail' });
    startSession(s, acc, m.token);
  },
  logout(s) {
    if (s.token) { delete sessionTokens[s.token]; saveTokens(); }
    leaveWorld(s); endPlay(s); s.marketOpen = false; s.acc = null; s.name = null; s.token = null;
    send(s, { t: 'logged_out' });
  },
  browse(s, m) { send(s, { t: 'browse', worlds: worldList(s, cleanWorld(m.q), !!m.lite), lite: !!m.lite }); },
  info(s, m) {
    const a = accounts[String(m.name || '').toLowerCase()]; if (!a) return;
    migrate(a);
    const online = [...sessions].find(o => o.acc === a);
    send(s, { t: 'info', name: a.name, rel: relation(s.acc, a), level: a.level, xp: a.xp, need: xpNeed(a.level), stats: a.stats, created: a.created,
      worn: a.worn, ...whereFor(s, a, online), online: !!online, seen: a.seen || 0, played: (a.played || 0) + (online?.since ? Date.now() - online.since : 0), recipes: (a.recipes || []).length, owns: [...index.keys()].filter((n) => ownerOf(n) === a.name).slice(0, 40) });
  },
  join(s, m) { joinWorld(s, m.world); },
  leave(s) { leaveWorld(s); send(s, { t: 'worlds', worlds: worldList(s) }); },
  pos(s, m) {
    const w = s.world; if (!w) return;
    s.x = Math.max(0, Math.min(W * TS - 20, +m.x || 0)); s.y = Math.max(-200, Math.min(H * TS, +m.y || 0));
    s.f = m.f < 0 ? -1 : 1;
    bcast(w, { t: 'ppos', name: s.name, x: s.x, y: s.y, vx: +m.vx || 0, f: s.f, g: !!m.g }, s);
    tryPickups(s);
  },
  punch(s, m) { punch(s, m.x | 0, m.y | 0, m.tool | 0); },
  place(s, m) { place(s, m.x | 0, m.y | 0, m.id | 0); },
  layout(s, m) {   // the player's own arrangement of backpack slots (ids or null for gaps)
    if (!Array.isArray(m.layout)) return;
    s.acc.layout = m.layout.slice(0, MAX_SLOTS).map((v) => (Number.isInteger(v) && ITEMS[v] ? v : null));
    accountsDirty = true;
  },
  wear(s, m) {
    const id = m.id | 0, it = ITEMS[id];
    if (!it || it.type !== 'wear' || !s.acc.inv[id]) return;
    if (s.acc.worn[it.slot] === id) delete s.acc.worn[it.slot]; else s.acc.worn[it.slot] = id;
    accountsDirty = true; sendInv(s);
    if (s.world) bcast(s.world, { t: 'pwear', name: s.name, worn: s.acc.worn });
  },
  drop(s, m) {
    const w = s.world, id = m.id | 0, n = Math.floor(+m.n);
    if (!w || !ITEMS[id] || !(n > 0) || (s.acc.inv[id] || 0) < n) return;
    if (s.trade) return msg(s, 'Finish your trade first.');
    addItem(s.acc, id, -n); fixWorn(s); sendInv(s);
    spawnDrop(w, s.x + 10 + s.f * 36, s.y + 12, id, n, s.name);
  },
  chat(s, m) {
    const text = String(m.text || '').replace(/\s+/g, ' ').trim().slice(0, 120);
    if (!text) return;
    const now = Date.now();
    s.chatTimes = (s.chatTimes || []).filter((t) => now - t < 5000);
    if (s.chatTimes.length >= 5) return send(s, { t: 'chat', kind: 'sys', text: 'Slow down! You are chatting too fast.' });
    s.chatTimes.push(now);
    if (!text.startsWith('/')) { if (s.world) bcast(s.world, { t: 'chat', from: s.name, text }); return; }
    const [cmd, ...rest] = text.slice(1).split(' '), arg = rest.join(' ');
    const sys = (t) => send(s, { t: 'chat', kind: 'sys', text: t });
    switch (cmd.toLowerCase()) {
      case 'msg': return privateMsg(s, rest[0], rest.slice(1).join(' '));
      case 'r': return s.lastPm ? privateMsg(s, s.lastPm, arg) : sys('Nobody has messaged you yet.');
      case 'me': if (s.world && arg) bcast(s.world, { t: 'chat', kind: 'me', from: s.name, text: arg }); return;
      case 'who': return sys(s.world ? `Players in ${s.world.name}: ${[...s.world.players].map((p) => p.name).join(', ')}` : 'You are not in a world.');
      case 'wave': case 'dance': case 'cheer': case 'cry': case 'laugh':
        if (s.world) bcast(s.world, { t: 'emote', name: s.name, e: cmd.toLowerCase() }); return;
      case 'friend': return arg ? friend(s, 'add', rest[0]) : sys('Usage: /friend name');
      case 'kick': case 'ban': case 'unban': case 'bans': return moderate(s, cmd.toLowerCase(), rest[0], rest[1]);
      default: return sys(`Unknown command /${cmd}. Type /help for a list.`);
    }
  },
  buy(s, m) {
    if (m.key === 'bpupgrade') {
      const cost = upgradeCost(s.acc);
      if (s.acc.slots >= MAX_SLOTS) return msg(s, 'Your backpack is already maxed out.');
      if (!spendSlock(s.acc, cost)) return msg(s, `You need ${cost} Solana Lock${cost > 1 ? 's' : ''}.`);
      s.acc.slots += 10; accountsDirty = true; sendInv(s);
      return msg(s, `Your backpack now holds ${s.acc.slots} stacks.`);
    }
    const item = SG.STORE.find(x => x.key === m.key); if (!item) return;
    if (item.give && !fits(s.acc, item.give)) return msg(s, 'Make room in your backpack first.');
    if (item.price.gems) { if (s.acc.gems < item.price.gems) return msg(s, 'Not enough gems.'); s.acc.gems -= item.price.gems; }
    else if (!spendSlock(s.acc, item.price.slock)) return msg(s, 'You don\'t have enough locks.');
    for (const [id, n] of Object.entries(item.give || {})) addItem(s.acc, +id, n);
    if (item.gems) s.acc.gems += item.gems;
    accountsDirty = true; sendInv(s); msg(s, `Bought ${item.name}.`);
  },
  convert(s, m) {
    if (m.dir === 'up') { if ((s.acc.inv[SLOCK] || 0) < 100) return msg(s, 'Need 100 Solana Locks.'); if (!fits(s.acc, { [DSLOCK]: 1 }, { [SLOCK]: 100 })) return msg(s, 'Make room in your backpack first.'); addItem(s.acc, SLOCK, -100); addItem(s.acc, DSLOCK, 1); }
    else { if (!s.acc.inv[DSLOCK]) return msg(s, 'No Diamond Solana Locks.'); if (!fits(s.acc, { [SLOCK]: 100 }, { [DSLOCK]: 1 })) return msg(s, 'Make room in your backpack first.'); addItem(s.acc, DSLOCK, -1); addItem(s.acc, SLOCK, 100); }
    sendInv(s);
  },
  trash(s, m) {
    const id = m.id | 0, n = Math.floor(+m.n);
    if (!ITEMS[id] || !(n > 0) || (s.acc.inv[id] || 0) < n) return;
    if (s.trade) return msg(s, 'Finish your trade first.');
    addItem(s.acc, id, -n); fixWorn(s); sendInv(s);
  },
  tut(s, m) { const n = Math.floor(+m.step); if (n >= -1 && n < 50) { s.acc.tut = n; accountsDirty = true; } },
  friend(s, m) { friend(s, m.act, m.name); },
  friends(s) { sendFriends(s); },
  privacy(s, m) { s.acc.hide = m.hide === true; accountsDirty = true; sendFriends(s); for (const k of s.acc.friends) { const o = accounts[k] && sessionOf(accounts[k]); if (o) sendFriends(o); } },
  mod(s, m) { if (['kick', 'ban'].includes(m.act)) moderate(s, m.act, m.name); },
  die(s) {
    const now = Date.now();
    if (!s.world || now - (s.lastDie || 0) < 800) return;
    s.lastDie = now;
    bcast(s.world, { t: 'pdie', name: s.name }, s);
  },


  trade_req(s, m) {
    const w = s.world; if (!w || s.trade) return;
    const o = [...w.players].find(p => p.name === m.to);
    if (!o || o === s) return;
    if (o.trade) return msg(s, `${o.name} is busy trading.`);
    o.invites = o.invites || new Set(); o.invites.add(s.name);
    send(o, { t: 'trade_invite', from: s.name });
    msg(s, `Trade request sent to ${o.name}.`);
  },
  trade_respond(s, m) {
    const o = s.world && [...s.world.players].find(p => p.name === m.from);
    if (!o || !s.invites?.has(m.from)) return;
    s.invites.delete(m.from);
    if (!m.ok) return msg(o, `${s.name} declined your trade.`);
    if (o.trade || s.trade) return msg(s, 'One of you is already trading.');
    const T = { a: o, b: s, offer: [{}, {}], acc: [false, false], v: 0 };
    o.trade = s.trade = T; tradeState(T);
  },
  trade_offer(s, m) {
    const T = s.trade; if (!T) return;
    const k = T.a === s ? 0 : 1;
    T.offer[k] = sanitizeOffer(s.acc, m.items); T.acc = [false, false]; T.v++;
    tradeState(T);
  },
  trade_accept(s, m) {
    const T = s.trade; if (!T || m.v !== T.v) return;
    const k = T.a === s ? 0 : 1;
    T.acc[k] = true;
    if (!(T.acc[0] && T.acc[1])) return tradeState(T);
    if (!execTrade(T)) { T.acc = [false, false]; T.v++; tradeState(T); return msg(s, 'Trade failed: items changed or a backpack is full.'); }
    for (const p of [T.a, T.b]) { fixWorn(p); stat(p, 'trades'); sendInv(p); }
    accountsDirty = true; saveAll();
    const w = T.a.world;
    endTrade(T.a, 'done');
    if (w) bcast(w, { t: 'chat', from: '', text: `${T.a.name} traded with ${T.b.name}.` });
  },
  trade_cancel(s) { endTrade(s, `${s.name} cancelled the trade.`); },
};

// ---------------- http + ws ----------------
const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.png': 'image/png', '.svg': 'image/svg+xml', '.webmanifest': 'application/manifest+json' };
const server = http.createServer((req, res) => {
  const url = decodeURIComponent(req.url.split('?')[0]);
  const file = path.join(__dirname, 'public', url === '/' ? 'index.html' : url);
  if (!file.startsWith(path.join(__dirname, 'public'))) { res.writeHead(403); return res.end(); }
  fs.readFile(file, (err, data) => {
    if (err) { res.writeHead(404); return res.end('Not found'); }
    res.writeHead(200, { 'content-type': MIME[path.extname(file)] || 'application/octet-stream', 'cache-control': 'no-cache' });
    res.end(data);
  });
});
const PUBLIC = new Set(['auth_nonce', 'auth', 'register', 'resume']);
const wss = new WebSocketServer({ server });
wss.on('connection', (ws) => {
  const s = { ws, name: null, acc: null, world: null, x: 0, y: 0, f: 1, lastHit: 0, trade: null };
  sessions.add(s);
  ws.on('message', (raw) => {
    let m; try { m = JSON.parse(raw); } catch { return; }
    if (!m || !Object.hasOwn(handlers, m.t)) return;
    const h = handlers[m.t];
    if (!h || (!PUBLIC.has(m.t) && !s.acc)) return;
    try { h(s, m); } catch (e) { console.error('handler', m.t, e); }
  });
  ws.on('close', () => { leaveWorld(s); endPlay(s); sessions.delete(s); });
});
server.listen(PORT, () => console.log(`Grow running on http://localhost:${PORT}`));
