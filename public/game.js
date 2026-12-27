// Grow client: state, networking, movement and input. The server owns worlds, inventories, trades and the market.
const EPS = 0.001, RANGE = 5;
let ws, config = {}, myName = null;
let inv = {}, gems = 0, worn = {}, linkedWallet = null, level = 1, xp = 0, xpNeed = 40, slots = 32, upCost = 1, recipes = new Set();
let world = null;                 // {name, fg, bg, trees, drops, owner, door}
let others = {};                  // name -> remote player
let tOff = 0;                     // server clock offset
let selected = 0;
const me = { x: 0, y: 0, w: 20, h: 30, vx: 0, vy: 0, g: false, f: 1, walk: 0, punchT: 0, punchA: 0, hurtT: 0, jumps: 0, seed: 0, hp: 100, dead: 0, deadAt: null, lastGround: 0, jumpBuf: 0 };
const sNow = () => Date.now() + tOff;
const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

// ======================= NETWORK =======================
let wsReady = null, stayIn = true, backTo = null;   // stayIn: sign back in after a drop. backTo: the world to return to
function ensureWS() {
  if (ws && ws.readyState === 1) return Promise.resolve();
  if (wsReady) return wsReady;
  // Never leave callers waiting forever: an attempt either opens or fails within 8s, then we retry.
  return (wsReady = new Promise((resolve, reject) => {
    const sock = new WebSocket((location.protocol === 'https:' ? 'wss://' : 'ws://') + location.host);
    ws = sock;
    const giveUp = setTimeout(() => sock.close(), 8000);
    sock.onopen = () => { clearTimeout(giveUp); wsReady = null; resolve(); };
    sock.onmessage = (e) => { const m = JSON.parse(e.data); (NET[m.t] || (() => {}))(m); };
    sock.onclose = () => {
      clearTimeout(giveUp); wsReady = null; reject(new Error('offline'));
      if (ws !== sock) return;
      if (world && stayIn) backTo = world.name; myName = null; tradeSt = null; showScreen('login'); walletBusy(false);
      $('#lerr').textContent = stayIn ? 'Lost the server. Reconnecting…' : 'You signed in on another device, so this one was signed out.';
      if (stayIn) setTimeout(() => boot(), 1500);
    };
  }));
}
const send = (o) => ws && ws.readyState === 1 && ws.send(JSON.stringify(o));
const at = (i) => [i % W * TS + 16, Math.floor(i / W) * TS + 16];

const NET = {
  auth_nonce(m) { signAuth(m.message); },
  auth_fail(m) { $('#lerr').textContent = m.text; walletBusy(false); },
  need_name(m) { $('#nameWallet').textContent = short(m.wallet); $('#nerr').textContent = ''; showScreen('name'); $('#nname').focus(); },
  name_fail(m) { $('#nerr').textContent = m.text; $('#nbtn').disabled = false; },
  kicked() { stayIn = false; },
  resume_fail() { store('sg_token', null); backTo = null; showScreen('login'); $('#lerr').textContent = ''; },
  logged_out() { guide.step = null; guideDraw(); store('sg_token', null); wallet?.disconnect(); wallet = null; walletAddr = null; myName = null; showScreen('login'); },
  hello(m) {
    myName = m.name; stayIn = true; config = m.config; me.seed = Math.random() * 5000; linkedWallet = m.wallet;
    store('sg_token', m.token); clearTimeout(signInTimer); walletBusy(false); $('#lerr').textContent = '';
    $('#menuWho').textContent = m.name; renderWorldList(m.worlds); showScreen('menu'); guideHello(m.tut);
    if (backTo) { send({ t: 'join', world: backTo }); backTo = null; }
  },
  worlds(m) { renderWorldList(m.worlds); showScreen('menu'); }, browse(m) { gotBrowse(m); },
  inv(m) {
    inv = m.inv; gems = m.gems; worn = m.worn; linkedWallet = m.wallet; level = m.level; xp = m.xp; xpNeed = m.need; slots = m.slots; upCost = m.upCost; layout = m.layout || []; recipes = new Set(m.recipes || []);
    refreshHUD(); if (tradeSt) renderTrade(); if (isOpen('store')) renderStore(); if (isOpen('market')) renderMarket(); if (isOpen('almanac')) renderAlmanac();
  },
  msg(m) { toast(m.text); },
  world(m) {
    world = m; tOff = m.now - Date.now(); others = {};
    for (const p of m.players) addOther(p);
    for (const k in dmg) delete dmg[k];
    particles.length = floaters.length = 0;
    me.x = m.door.x * TS + 6; me.y = m.door.y * TS + 2; me.vx = me.vy = 0; me.hp = 100; me.dead = 0;
    cameIn = performance.now(); showScreen('game'); cam.x = me.x + 10 - VW / 2; cam.y = me.y - VH * .55;
    $('#chatlog').innerHTML = ''; updateWorldName();
    const n = m.players.length; sysChat(`You're in ${m.name}. ${n ? `${n} other${n > 1 ? 's' : ''} here.` : 'Nobody else is here.'}${m.owner ? ` It belongs to ${m.owner}.` : ''}`);
  },
  owner(m) { if (world) { world.owner = m.owner; updateWorldName(); } },
  tile(m) {
    if (!world) return; const grew = m.fg && !world.fg[m.i] || m.bg && !world.bg[m.i];
    world.fg[m.i] = m.fg; world.bg[m.i] = m.bg; if (m.tree) world.trees[m.i] = m.tree; else delete world.trees[m.i]; touch(world, m.i);
    const [x, y] = at(m.i); if (grew) { SND.place(m.fg || m.bg); dust(x, y + 12, 5); }
  },
  hit(m) {
    if (!world) return; const [cx, cy] = at(m.i), tree = world.trees[m.i], id = world.fg[m.i] || world.bg[m.i];
    if (m.strong) { SND.hit(4); return floatText(cx, cy - 10, "Won't budge"); }
    if (m.broke) { delete dmg[m.i]; if (tree) { SND.rustle(); burst(cx, cy - 12, leafCol(tree.s), 16); burst(cx, cy, '#5e4530', 5); } else { SND.smash(id); debris(cx, cy, id, 13); } dust(cx, cy, 5); if (Math.hypot(cx - me.x, cy - me.y) < 200) cam.shake = 2.2; }
    else { dmg[m.i] = { h: m.h, hp: m.hp, t: performance.now() }; if (tree) { SND.rustle(); burst(cx, cy - 14, leafCol(tree.s), 4); } else { SND.hit(id); debris(cx, cy, id, 4); } }
  },
  spliced(m) {
    const [cx, cy] = at(m.i); SND.graft(); glint(cx, cy, 16); burst(cx, cy - 6, leafCol(m.from[0]), 6); burst(cx, cy - 6, leafCol(m.from[1]), 6);
    if (m.by === myName) { floatText(cx, cy - 26, ITEMS[m.res].name + ' tree', '#d5e39a'); if (m.first) discovery(m); }
    else sysChat(`${m.by} spliced a ${ITEMS[m.res].name} tree.`);
  },
  punch(m) { const p = others[m.name]; if (p) aimPunch(p, m.x, m.y); },
  drop_add(m) { if (world) { m.d.t0 = performance.now(); world.drops[m.d.id] = m.d; } },
  drop_del(m) {
    if (!world) return; const d = world.drops[m.id]; delete world.drops[m.id]; if (d) { glint(d.x, d.y, 4); const who = m.by === myName ? me : others[m.by]; if (who) particles.push({ k: 'fly', item: d.item, n: d.n, x: d.x, y: d.y, vx: 0, vy: 0, who, life: 0, max: .17 }); }
    if (m.by === myName) { if (m.item === 'gem') { SND.gem(); floatText(me.x + 10, me.y - 12, `+${m.n}`, '#f0a79c'); } else { SND.pick(); floatText(me.x + 10, me.y - 12, `${m.n > 1 ? m.n + ' ' : ''}${ITEMS[m.item].name}`); } }
  },
  drop_upd(m) { const d = world?.drops[m.id]; if (!d) return; d.n = m.n; if (m.by === myName) { SND.pick(); floatText(me.x + 10, me.y - 12, `${m.taken} ${ITEMS[m.item].name}`); } },
  pdie(m) { const p = others[m.name]; if (!p) return; p.ghost = performance.now(); p.gx = p.x; p.gy = p.y; dust(p.x + 10, p.y + 18, 12, '210,205,195'); },
  pjoin(m) { addOther(m.p); }, pleave(m) { const p = others[m.name]; if (p) dust(p.x + 10, p.y + 20, 8); delete others[m.name]; },
  ppos(m) { const p = others[m.name]; if (!p) return; Object.assign(p, { tx: m.x, ty: m.y, vx: m.vx, f: m.f, g: m.g, seen: performance.now() }); },
  pwear(m) { if (m.name === myName) worn = m.worn; else if (others[m.name]) others[m.name].worn = m.worn; },
  chat(m) {
    const who = (n) => `<b style="color:${nameColor(n)}">${esc(n)}</b>`;
    if (m.kind === 'pm_in') { addChat(`${who(m.from)} to you: ${esc(m.text)}`, 'pm'); return toast(`${m.from} messaged you`); }
    if (m.kind === 'pm_out') return addChat(`you to ${who(m.to)}: ${esc(m.text)}`, 'pm');
    if (m.kind === 'enter') return addChat(esc(m.text.replace(/^<|>$/g, '')), 'enter');
    const p = m.from === myName ? me : others[m.from];
    if (m.kind === 'me') { addChat(`${esc(m.from)} ${esc(m.text)}`, 'me'); if (p) p.bubble = { text: m.text, t: performance.now() }; return; }
    if (!m.from) return sysChat(m.text);
    addChat(`${who(m.from)} ${esc(m.text)}`); if (p) p.bubble = { text: m.text, t: performance.now() };
  },
  emote(m) { const p = m.name === myName ? me : others[m.name]; if (p) p.emote = { e: m.e, t: performance.now() }; },
  trade_invite(m) { $('#invFrom').textContent = m.from; $('#invite').classList.remove('hidden'); $('#invite').dataset.from = m.from; SND.pick(); },
  trade(m) { tradeSt = m; $('#trade').classList.remove('hidden'); renderTrade(); },
  trade_end(m) { tradeSt = null; $('#trade').classList.add('hidden'); if (m.reason === 'done') SND.coin(); toast(m.reason === 'done' ? 'Trade done.' : m.reason); },
  levelup(m) { const p = m.name === myName ? me : others[m.name]; if (!p) return; if (p !== me) p.level = m.level; SND.level(); glint(p.x + 10, p.y + 8, 18); floatText(p.x + 10, p.y - 24, `Level ${m.level}`, '#f3dca0'); },
  info(m) { renderInfo(m); },
  friends(m) { friends = m; renderFriends(); },
  friend_ask(m) { SND.pick(); askedBy(m.from); },
  market(m) { market = { list: new Map(m.listings.map((l) => [l.lid, l])), sales: m.sales, max: m.max }; proceeds = m.proceeds; renderMarket(); },
  market_add(m) { market?.list.set(m.l.lid, m.l); renderMarket(); },
  market_del(m) { market?.list.delete(m.lid); if (m.sale) market?.sales.push(m.sale); renderMarket(); },
  market_purse(m) { if (m.proceeds > proceeds) SND.coin(); proceeds = m.proceeds; refreshHUD(); if (isOpen('market')) renderMarket(); },
};
function addOther(p) { others[p.name] = { ...p, tx: p.x, ty: p.y, w: 20, h: 30, walk: 0, punchT: 0, punchA: 0, seed: Math.random() * 5000 }; }

// ======================= PHYSICS =======================
function tileAt(tx, ty) { return (tx < 0 || ty < 0 || tx >= W || ty >= H) ? 0 : world.fg[ty * W + tx]; }
function solidAt(tx, ty) { if (tx < 0 || tx >= W || ty >= H) return true; if (ty < 0) return false; return SG.isSolid(world.fg[ty * W + tx]); }
function rectHits(x, y, w, h) {
  for (let ty = Math.floor(y / TS); ty <= Math.floor((y + h - EPS) / TS); ty++)
    for (let tx = Math.floor(x / TS); tx <= Math.floor((x + w - EPS) / TS); tx++) if (solidAt(tx, ty)) return true;
  return false;
}
function inRange(tx, ty) { return Math.hypot((tx + .5) * TS - (me.x + 10), (ty + .5) * TS - (me.y + 15)) <= RANGE * TS; }
const keys = {};
function platformRow(ty) {
  for (let tx = Math.floor(me.x / TS); tx <= Math.floor((me.x + me.w - EPS) / TS); tx++) if (SG.isPlatform(tileAt(tx, ty))) return true;
  return false;
}
function die() {
  if (me.dead || !world) return;
  me.dead = performance.now(); me.deadAt = { x: me.x, y: me.y }; me.vx = me.vy = 0; mouse.down = false; cam.shake = 5; SND.die();
  dust(me.x + 10, me.y + 18, 14, '210,205,195'); send({ t: 'die' }); setTimeout(respawn, 1200);
}
function respawn() {
  if (!world) return;
  me.x = world.door.x * TS + 6; me.y = world.door.y * TS + 2; me.vx = me.vy = 0; me.hp = 100; me.dead = 0; me.jumps = 0; me.sq = me.sqv = 0; dust(me.x + 10, me.y + 24, 8);
  send({ t: 'pos', x: me.x, y: me.y, vx: 0, f: me.f, g: true }); lastPos = performance.now();
}
const RUN = 235, GRAV = 1500;
const toward = (v, to, by) => (v < to ? Math.min(to, v + by) : Math.max(to, v - by));
const snapX = () => { me.x = me.vx > 0 ? Math.floor((me.x + me.w - EPS) / TS) * TS - me.w : (Math.floor(me.x / TS) + 1) * TS; };
function stepMe(h, now, dir, J, D) {
  if (rectHits(me.x, me.y, me.w, me.h)) {              // a block appeared where we stand: slip out the shortest way
    out: for (let r = 1; r <= TS; r++) for (const [ax, ay] of [[0, -1], [-1, 0], [1, 0], [0, 1]]) if (!rectHits(me.x + ax * r, me.y + ay * r, me.w, me.h)) { me.x += ax * r; me.y += ay * r; break out; }
  }
  const icy = me.g && tileAt(Math.floor((me.x + 10) / TS), Math.floor((me.y + me.h + 2) / TS)) === 17, turning = dir && me.vx * dir < 0, was = me.g;
  // running: quick to start, quicker to turn, less grip in the air and hardly any on ice
  const grip = icy ? (dir ? 420 : 150) : me.g ? (turning ? 3300 : dir ? 1750 : 2300) : dir ? (turning ? 2000 : 1350) : 620;
  if (turning && me.g && !icy && Math.abs(me.vx) > 170 && now - (me.skid || 0) > 260) { me.skid = now; dust(me.x + 10 + Math.sign(me.vx) * 8, me.y + 29, 4); }
  me.vx = toward(me.vx, dir * RUN, grip * h); if (dir) me.f = dir;
  // jumping: early presses are remembered, and there's a moment of grace after leaving an edge
  if (me.g) { me.lastGround = now; me.jumps = 0; }
  if (now - me.jumpBuf < 120) {
    if (me.jumps === 0 && now - me.lastGround < 100) { me.vy = -512; me.jumps = 1; me.jumpBuf = me.lastGround = 0; me.jumpNew = false; me.g = false; me.sqv = -2.6; SND.jump(); dust(me.x + 10, me.y + 30, 3); }
    else if (me.jumpNew && worn.back === 240 && me.jumps < 2) { me.vy = -470; me.jumps = 2; me.jumpBuf = 0; me.jumpNew = false; me.sqv = -2.2; SND.jump(); dust(me.x + 10, me.y + 28, 6, '230,228,220'); }
  }
  // gravity: light at the top of a held jump, heavier on the way down
  me.glide = worn.back === 240 && J && !me.g && me.vy > 60 && me.jumps > 1;
  const g = me.glide ? 700 : J && Math.abs(me.vy) < 70 ? GRAV * .62 : me.vy > 0 ? GRAV * 1.22 : GRAV, top = me.glide ? 125 : 780, v0 = me.vy;
  me.vy = me.glide && me.vy > top ? toward(me.vy, top, 2600 * h) : Math.min(top, me.vy + g * h);
  me.x += me.vx * h;
  if (rectHits(me.x, me.y, me.w, me.h)) {
    let up = 0; if (!me.g && dir && me.vy > -120) for (let r = 1; r <= 7 && !up; r++) if (!rectHits(me.x, me.y - r, me.w, me.h)) up = r;
    if (up) { me.y -= up; me.vy = Math.min(me.vy, 0); } else { snapX(); me.vx = 0; }      // feet just short of a ledge still make it
  }
  const prevBottom = me.y + me.h, fall = me.vy; me.y += (v0 + me.vy) / 2 * h;
  if (rectHits(me.x, me.y, me.w, me.h)) {
    let side = 0; if (fall < 0) for (let r = 1; r <= 8 && !side; r++) for (const q of [r, -r]) if (!side && !rectHits(me.x + q, me.y, me.w, me.h)) side = q;
    if (side) me.x += side;                              // clipping a corner with your head slides you round it
    else { me.y = fall > 0 ? Math.floor((me.y + me.h - EPS) / TS) * TS - me.h : (Math.floor(me.y / TS) + 1) * TS; me.vy = 0; }
  } else if (me.vy > 0 && !D) {                          // one-way platforms
    const ty = Math.floor((me.y + me.h - EPS) / TS); if (prevBottom <= ty * TS + .5 && platformRow(ty)) { me.y = ty * TS - me.h; me.vy = 0; }
  }
  const row = Math.round((me.y + me.h) / TS); me.g = me.vy >= 0 && (rectHits(me.x, me.y + 1, me.w, me.h) || (!D && Math.abs((me.y + me.h) / TS - row) < .02 && platformRow(row)));
  if (me.g) me.glide = false; if (me.g && !was && fall > 260) { SND.land(); dust(me.x + 10, me.y + 30, 4 + Math.min(8, fall / 90)); }
}
// Everything about how a body carries itself: stride, lean, squash on landing, the swing of a cape.
function animate(p, dt, vy) {
  if (!(dt > 0)) return; const to = (key, v, rate) => (p[key] = (p[key] ?? v) + (v - (p[key] ?? v)) * Math.min(1, dt * rate)), sp = Math.abs(p.vx || 0);
  const was = p.walk; p.walk += p.g ? sp * dt * .088 : 0; p.run ??= 0; p.airK ??= 0; to('run', p.g && sp > 14 ? Math.min(1, .35 + sp / 300) : 0, 16); to('airK', p.g ? 0 : 1, p.g ? 24 : 15); to('vyS', p.g ? 0 : vy, 16);
  if (p === me && p.g && sp > 60 && Math.floor(p.walk / Math.PI) !== Math.floor(was / Math.PI)) SND.step();
  if (p.g && p.wasG === false) p.sqv = (p.sqv || 0) + clamp((p.fallV || 0) / 780) * 5.2; p.wasG = p.g; p.fallV = p.g ? 0 : Math.max(0, vy);
  const h = Math.min(dt, .03); p.sqv = ((p.sqv || 0) - (p.sq || 0) * 520 * h) * Math.exp(-17 * h); p.sq = (p.sq || 0) + p.sqv * h;
  p.fs ??= p.f; p.fs = toward(p.fs, p.f, dt * 15); const acc = (p.vx - (p.vxL ?? p.vx)) / dt; p.vxL = p.vx;
  to('lean', p.g ? clamp(sp / RUN) * .07 + clamp(acc * p.f / 2600, -1, 1) * .1 : clamp(p.vx * p.f / RUN, -1, 1) * .05, 13); to('capeR', clamp(sp / RUN) * .55 + clamp((p.vyS || 0) / 700, -.2, 1) * .6, 8);
  p.gd = 999; if (!p.g) { const x = Math.floor((p.x + 10) / TS), y0 = Math.floor((p.y + 29) / TS); for (let y = y0; y < y0 + 6; y++) if (solidAt(x, y) || SG.isPlatform(tileAt(x, y))) { p.gd = Math.max(0, y * TS - p.y - 30); break; } }
}
let jumpHeld = false, lastPos = 0, lastSent = '';

function update(dt, now) {
  for (const p of particles) {
    p.life += dt; if (p.k === 'chip') { p.vy += 900 * dt; p.rot += p.vr * dt; if (world && p.vy > 0 && solidAt(Math.floor(p.x / TS), Math.floor((p.y + p.vy * dt) / TS))) { p.vy *= -.32; p.vx *= .55; p.vr *= .4; } } else if (p.k === 'glint') p.vy += 60 * dt; else p.vx *= 1 - 2 * dt;
    p.x += p.vx * dt; p.y += p.vy * dt;
  }
  for (let i = particles.length - 1; i >= 0; i--) if (particles[i].life > particles[i].max) particles.splice(i, 1);
  for (const f of floaters) f.age += dt; while (floaters.length && floaters[0].age > 1.5) floaters.shift();
  cam.shake *= Math.max(0, 1 - dt * 12);
  if (!world) return;
  const typing = document.activeElement === $('#chatin') || !!me.dead;
  const L = !typing && (keys.ArrowLeft || keys.KeyA || keys.left), R = !typing && (keys.ArrowRight || keys.KeyD || keys.right);
  const J = !typing && (keys.ArrowUp || keys.KeyW || keys.Space || keys.jump), D = !typing && (keys.ArrowDown || keys.KeyS || keys.down);
  if (!me.dead) {
    // Short steps of equal length, so movement is the same on every screen however fast it draws.
    const dir = (R ? 1 : 0) - (L ? 1 : 0), n = Math.max(1, Math.ceil(dt * 120)); if (J && !jumpHeld) { me.jumpBuf = now; me.jumpNew = true; }
    if (!J && jumpHeld && me.vy < -170 && me.jumps) me.vy *= .5;        // letting go early makes a short hop
    jumpHeld = J; for (let s = 0; s < n; s++) stepMe(dt / n, now, dir, J, D); me.jumpNew = false;

    // hazards: spikes kill, lava burns (three touches and you're gone); health slowly comes back
    let hz = null;
    for (let ty = Math.floor((me.y - 1) / TS); ty <= Math.floor((me.y + me.h) / TS); ty++)
      for (let tx = Math.floor((me.x - 1) / TS); tx <= Math.floor((me.x + me.w) / TS); tx++) {
        const it = ITEMS[tileAt(tx, ty)];
        if (it?.kill) { const sx = tx * TS, sy = ty * TS + 6; if (me.x < sx + TS && me.x + me.w > sx && me.y < sy + TS && me.y + me.h > sy) hz = 'kill'; }
        else if (it?.hurt && !hz) hz = 'lava';
      }
    if (hz === 'kill') die();
    else if (hz === 'lava' && now - me.hurtT > 500) { me.hp -= 34; me.vy = -480; me.vx = -me.f * 150; me.g = false; me.hurtT = now; cam.shake = 3; SND.hurt(); burst(me.x + 10, me.y + 28, '#f0761a', 9); if (me.hp <= 0) die(); }
    else if (now - me.hurtT > 3000) me.hp = Math.min(100, me.hp + 25 * dt);
    if (me.y > H * TS) die();
  }
  me.worn = worn; me.look = isTouch() || me.dead ? 0 : Math.atan2(mouse.y + cam.y - me.y - 8, Math.max(24, Math.abs(mouse.x + cam.x - me.x - 10))); animate(me, dt, me.vy);

  // remote players: smooth toward target
  for (const p of Object.values(others)) {
    const k = p.ghost && performance.now() - p.ghost < 1200 ? 1 : Math.min(1, dt * 14);
    if (now - p.seen < 140 && !solidAt(Math.floor((p.tx + (p.vx > 0 ? 21 : -1)) / TS), Math.floor((p.ty + 15) / TS))) p.tx += p.vx * dt;   // carry on between updates
    const y0 = p.y; p.x += (p.tx - p.x) * k; p.y += (p.ty - p.y) * k; if (dt > 0) p.vyR = (p.vyR || 0) + ((p.y - y0) / dt - (p.vyR || 0)) * Math.min(1, dt * 18); animate(p, dt, p.g ? 0 : p.vyR);
  }

  // camera looks slightly ahead
  const cx = Math.max(0, Math.min(W * TS - VW, me.x + 10 + me.vx * .16 - VW / 2)), cy = Math.max(-200, Math.min(H * TS - VH, me.y + 15 - VH * .54));
  cam.x += (cx - cam.x) * Math.min(1, dt * 6); cam.y += (cy - cam.y) * Math.min(1, dt * 7);
  if (W * TS < VW) cam.x = (W * TS - VW) / 2;

  const s = `${Math.round(me.x)},${Math.round(me.y)},${me.f},${me.g},${Math.round(me.vx)}`;
  if (!me.dead && ((s !== lastSent && now - lastPos > 60) || now - lastPos > 1000)) { send({ t: 'pos', x: me.x, y: me.y, vx: me.vx, f: me.f, g: me.g }); lastSent = s; lastPos = now; }
  if (mouse.down && now - lastAct > 200) actAtMouse(); else if (keys.use && now - lastAct > 200) useAhead();
}

// ======================= ACTIONS / INPUT =======================
const mouse = { x: 0, y: 0, cx: 0, cy: 0, down: false, id: null };
let lastAct = 0;
function aimPunch(p, tx, ty) {
  const dx = (tx + .5) * TS - (p.x + 10), dy = (ty + .5) * TS - (p.y + 14);
  p.f = dx < 0 ? -1 : 1; p.punchT = performance.now(); p.punchA = Math.atan2(dy, Math.abs(dx));
}
const ripe = (t) => sNow() - t.t >= SG.growMs(t.s);
// Standing in the doorway, a bare-handed punch at yourself takes you back out to the worlds menu.
const inDoorway = () => world && !me.dead && Math.floor((me.x + 10) / TS) === world.door.x && Math.floor((me.y + 15) / TS) === world.door.y;
let cameIn = 0, leaving = 0;
function leaveByDoor(w) {
  if (selected !== 0 || !inDoorway() || Math.floor(w.x / TS) !== world.door.x || Math.floor(w.y / TS) !== world.door.y) return false;
  const now = performance.now(); if (now - leaving < 1500 || now - cameIn < 700) return true;     // not the click that brought you in
  leaving = now; const name = world.name; aimPunch(me, world.door.x, world.door.y); SND.swing(); mouse.down = false; hideTip(); setTimeout(() => { if (world?.name === name) leaveWorld(); }, 260); return true;
}
function act(tx, ty) {
  if (!world || me.dead || tx < 0 || ty < 0 || tx >= W || ty >= H || !inRange(tx, ty)) return;
  const i = ty * W + tx, f = world.fg[i], b = world.bg[i], tree = world.trees[i], it = ITEMS[selected];
  if (selected === WRENCH) {
    if (ITEMS[f]?.type === 'lock') toast(`This world belongs to ${world.owner}.`);
    else if (tree) toast(treeText(tree));
    else if (f) toast(ITEMS[f].hp === Infinity ? `${ITEMS[f].name}. It can't be broken.` : `${ITEMS[f].name}. Breaks in ${ITEMS[f].hp} hits.`);
    return;
  }
  aimPunch(me, tx, ty);
  let place = false;
  if (selected && inv[selected] > 0) {
    if (it.type === 'seed') place = !f;               // on a tree, the server decides whether the graft takes
    else if (it.type === 'bg') place = !b && !f && !tree;
    else if (['block', 'platform', 'lock', 'spikes', 'deco'].includes(it.type)) place = !f && !tree;
  }
  if (place) { hideTip(); send({ t: 'place', x: tx, y: ty, id: selected }); }
  else if (selected === 0 || it?.type === 'wear') { SND.swing(); send({ t: 'punch', x: tx, y: ty, tool: selected }); }
}
// With the Wrench in hand a wrench shows beside every name. That icon is the only way into a profile.
const wrenchAt = new Map();                      // name -> centre of the icon, set as names are drawn
function wrenchHit(w, touch) {
  if (selected !== WRENCH) return null; let best = null, near = Math.max(9, (touch ? 24 : 13) / ZOOM);
  for (const [name, [x, y]] of wrenchAt) { const d = Math.hypot(w.x - x, w.y - y); if (d < near) { near = d; best = name; } }
  return best === null ? null : best === myName ? { ...me, name: myName, worn, level } : others[best] || null;
}
function worldMouse() { return { x: mouse.x + cam.x, y: mouse.y + cam.y }; }
function actAtMouse() { lastAct = performance.now(); const w = worldMouse(); act(Math.floor(w.x / TS), Math.floor(w.y / TS)); }
// The Use button (touch): works on the block in front of you, or below you while the pad is held down.
function useAhead() {
  lastAct = performance.now(); if (!world || me.dead) return;
  const x = Math.floor((me.x + 10) / TS), y = Math.floor((me.y + 15) / TS), it = ITEMS[selected], hit = !selected || selected === WRENCH || it.type === 'wear', near = (tx) => Math.floor(((me.f > 0 ? me.x + 20 : me.x) + me.f * 6) / TS) === tx ? tx : x + me.f;
  const f = near(x + me.f), any = (a, b) => tileAt(a, b) || world.trees[b * W + a], spots = keys.down ? [[x, y + 1]] : [[f, y], [f, y + 1], [f, y - 1]];
  const t = spots.find(([a, b]) => (hit ? any(a, b) : it.type === 'seed' ? !tileAt(a, b) : !any(a, b))) || (hit && world.bg[y * W + f] ? [f, y] : spots[0]);
  hover = { x: t[0], y: t[1] }; act(t[0], t[1]);
}
function setMouse(e) { mouse.cx = e.clientX; mouse.cy = e.clientY; mouse.x = e.clientX / ZOOM; mouse.y = e.clientY / ZOOM; }
function treeText(t) {
  const left = SG.growMs(t.s) - (sNow() - t.t), n = ITEMS[t.s].name + ' tree', p = t.from ? `, spliced from ${ITEMS[t.from[0]].name} and ${ITEMS[t.from[1]].name}` : '';
  return `${n}${p}. ${left > 0 ? 'Ready in ' + fmtTime(left) + '.' : 'Ready to harvest.'}`;
}
// What the cursor says over a tree. With a seed in hand it previews the graft.
function treeTip(t) {
  const it = ITEMS[selected]; if (it?.type !== 'seed' || !inv[selected]) return esc(treeText(t));
  const a = ITEMS[t.s].name, b = ITEMS[it.of].name, res = SG.splice(t.s, it.of);
  if (t.from) return `<b>${esc(a)} tree</b><br>Already spliced once. It won't take another seed.`;
  if (ripe(t)) return `<b>${esc(a)} tree</b><br>Fully grown, too late to splice.`;
  if (!res) return `${esc(a)} + ${esc(b)}<br>These won't take to each other.`;
  return `${esc(a)} + ${esc(b)}<br><b class="gold">${recipes.has(SG.recipeKey(t.s, it.of)) ? 'Makes ' + esc(ITEMS[res].name) : 'Something new. Try it.'}</b>`;
}

// Fingers on the world: one digs or builds, two zoom.
const fingers = new Map(); let pinch = 0, pressT = 0;
const spread = () => { const [a, b] = [...fingers.values()]; return Math.max(24, Math.hypot(a[0] - b[0], a[1] - b[1])); };
function press() { clearTimeout(pressT); pressT = 0; if (!world || me.dead || leaveByDoor(worldMouse())) return; mouse.down = true; actAtMouse(); }
function startPinch() { clearTimeout(pressT); pressT = 0; mouse.down = false; mouse.id = null; hover = null; hideTip(); pinch = spread(); }
cv.addEventListener('pointermove', (e) => {
  if (fingers.has(e.pointerId)) { fingers.set(e.pointerId, [e.clientX, e.clientY]); if (pinch) { if (fingers.size > 1) { const d = spread(); zoomBy(d / pinch); pinch = d; } return; } }
  if (e.pointerType !== 'mouse' && e.pointerId !== mouse.id) return;
  setMouse(e); if (!world) return;
  const w = worldMouse(), tx = Math.floor(w.x / TS), ty = Math.floor(w.y / TS); hover = { x: tx, y: ty };
  const t = world.trees[ty * W + tx]; if (t) showTip(e, treeTip(t)); else if (e.pointerType === 'mouse' && selected === 0 && inDoorway() && tx === world.door.x && ty === world.door.y) showTip(e, 'Punch yourself to leave'); else hideTip();
});
cv.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') { hover = null; mouse.down = false; hideTip(); } });
cv.addEventListener('pointerdown', (e) => {
  const touch = e.pointerType !== 'mouse'; if (touch) { useTouch(); if (!world) return; fingers.set(e.pointerId, [e.clientX, e.clientY]); if (fingers.size === 2) return startPinch(); if (fingers.size > 2) return; }
  setMouse(e); if (!world) return; mouse.id = e.pointerId;
  $('#chatin').blur();
  const w = worldMouse(); if (touch) { hover = { x: Math.floor(w.x / TS), y: Math.floor(w.y / TS) }; const t = world.trees[hover.y * W + hover.x]; if (t) showTip(e, treeTip(t)); else hideTip(); }
  if (selected === WRENCH) { const p = wrenchHit(w, touch); if (p) { SND.click(); return openPlayer(p); } }
  if (touch) return void (pressT = setTimeout(press, 70));   // a beat to see whether a second finger is coming to pinch
  press();
});
for (const ev of ['pointerup', 'pointercancel']) addEventListener(ev, (e) => { if (fingers.delete(e.pointerId) && pinch) { if (!fingers.size) pinch = 0; return; } if (e.pointerId !== mouse.id) return; if (pressT && ev === 'pointerup') press(); clearTimeout(pressT); pressT = 0; mouse.down = false; if (e.pointerType !== 'mouse') { mouse.id = null; setTimeout(() => { if (!mouse.down) { hover = null; hideTip(); } }, 900); } });
cv.addEventListener('contextmenu', (e) => e.preventDefault());
cv.addEventListener('wheel', (e) => { e.preventDefault(); if (world) zoomBy(Math.exp(-Math.max(-150, Math.min(150, e.deltaY * (e.deltaMode ? 33 : 1))) * (e.ctrlKey ? .008 : .0014))); }, { passive: false });   // a trackpad pinch arrives as ctrl+wheel

addEventListener('keydown', (e) => {
  if (document.activeElement === $('#chatin')) { if (e.key === 'Enter') { sendChat(); closeChat(); } if (e.key === 'Escape') closeChat(); return; }
  if (e.key === 'Escape') closeModals();
  if (/INPUT|SELECT/.test(e.target.tagName) || !world || e.ctrlKey || e.metaKey) return;
  keys[e.code] = true;
  if (e.key === 'Enter') { openChat(); e.preventDefault(); }
  if (e.code === 'KeyB' || e.code === 'KeyI') toggleInv();
  if (e.code === 'KeyM') openMarket(); if (e.code === 'KeyL') openAlmanac();
  if (e.code === 'KeyR') die();
  if (/^Digit[1-9]$/.test(e.code)) { const id = invCells()[+e.code.slice(5) - 1]; if (id != null) selectItem(id); }
  if (e.code === 'Space' || e.code.startsWith('Arrow')) e.preventDefault();
});
addEventListener('keyup', (e) => (keys[e.code] = false));
addEventListener('blur', () => { for (const k in keys) keys[k] = false; fingers.clear(); pinch = 0; mouse.down = false; });

// ======================= TOUCH =======================
const isTouch = () => document.documentElement.classList.contains('touch');
function useTouch() { if (isTouch()) return; document.documentElement.classList.add('touch'); $('#chatin').placeholder = 'Say something'; if (world) renderInv(); }
if (matchMedia('(pointer:coarse)').matches) useTouch();
const grab = (el, id) => { try { el.setPointerCapture(id); } catch {} };
const buzz = (ms) => { try { navigator.vibrate?.(ms); } catch {} };
document.querySelectorAll('#touch [data-k]').forEach((b) => {
  b.addEventListener('pointerdown', (e) => { e.preventDefault(); grab(b, e.pointerId); keys[b.dataset.k] = true; b.classList.add('on'); buzz(8); if (b.dataset.k === 'use') useAhead(); });
  for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) b.addEventListener(ev, () => { keys[b.dataset.k] = false; b.classList.remove('on'); if (b.dataset.k === 'use') hover = null; });
});
{ // One pad for the left thumb: slide between left and right without lifting, pull down to drop through platforms.
  const pad = $('#pad'); let id = null;
  const set = (e) => { const r = pad.getBoundingClientRect(), dx = e.clientX - r.left - r.width / 2, dy = e.clientY - r.top - r.height / 2, side = Math.abs(dx) > 9 && Math.abs(dx) > dy * .7; keys.left = side && dx < 0; keys.right = side && dx > 0; keys.down = dy > 26; pad.dataset.dir = keys.left ? 'l' : keys.right ? 'r' : keys.down ? 'd' : ''; };
  const end = (e) => { if (e.pointerId !== id) return; id = null; keys.left = keys.right = keys.down = false; pad.dataset.dir = ''; };
  pad.addEventListener('pointerdown', (e) => { e.preventDefault(); if (id !== null) return; id = e.pointerId; grab(pad, id); buzz(8); set(e); });
  pad.addEventListener('pointermove', (e) => { if (e.pointerId === id) set(e); }); for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) pad.addEventListener(ev, end);
}
for (const ev of ['contextmenu', 'gesturestart', 'dblclick']) document.addEventListener(ev, (e) => { if (isTouch() && !e.target.closest('input,code')) e.preventDefault(); });
