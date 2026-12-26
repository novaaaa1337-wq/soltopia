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
  logged_out() { store('sg_token', null); wallet?.disconnect(); wallet = null; walletAddr = null; myName = null; showScreen('login'); },
  hello(m) {
    myName = m.name; stayIn = true; config = m.config; me.seed = Math.random() * 5000; linkedWallet = m.wallet;
    store('sg_token', m.token); clearTimeout(signInTimer); walletBusy(false); $('#lerr').textContent = '';
    $('#menuWho').textContent = m.name; renderWorldList(m.worlds); showScreen('menu');
    if (backTo) { send({ t: 'join', world: backTo }); backTo = null; }
  },
  worlds(m) { renderWorldList(m.worlds); showScreen('menu'); },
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
    showScreen('game'); cam.x = me.x + 10 - VW / 2; cam.y = me.y - VH * .55;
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
  drop_add(m) { if (world) world.drops[m.d.id] = m.d; },
  drop_del(m) {
    if (!world) return; const d = world.drops[m.id]; delete world.drops[m.id]; if (d) glint(d.x, d.y, 4);
    if (m.by === myName) { if (m.item === 'gem') { SND.gem(); floatText(me.x + 10, me.y - 12, `+${m.n}`, '#f0a79c'); } else { SND.pick(); floatText(me.x + 10, me.y - 12, `${m.n > 1 ? m.n + ' ' : ''}${ITEMS[m.item].name}`); } }
  },
  drop_upd(m) { const d = world?.drops[m.id]; if (!d) return; d.n = m.n; if (m.by === myName) { SND.pick(); floatText(me.x + 10, me.y - 12, `${m.taken} ${ITEMS[m.item].name}`); } },
  pdie(m) { const p = others[m.name]; if (!p) return; p.ghost = performance.now(); p.gx = p.x; p.gy = p.y; dust(p.x + 10, p.y + 18, 12, '210,205,195'); },
  pjoin(m) { addOther(m.p); }, pleave(m) { const p = others[m.name]; if (p) dust(p.x + 10, p.y + 20, 8); delete others[m.name]; },
  ppos(m) { const p = others[m.name]; if (!p) return; Object.assign(p, { tx: m.x, ty: m.y, vx: m.vx, f: m.f, g: m.g }); },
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
  me.x = world.door.x * TS + 6; me.y = world.door.y * TS + 2; me.vx = me.vy = 0; me.hp = 100; me.dead = 0; me.jumps = 0; dust(me.x + 10, me.y + 24, 8);
  send({ t: 'pos', x: me.x, y: me.y, vx: 0, f: me.f, g: true }); lastPos = performance.now();
}
let jumpHeld = false, lastPos = 0, lastSent = '', stepAt = 0;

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
    const target = ((R ? 1 : 0) - (L ? 1 : 0)) * 230, foot = Math.floor((me.y + me.h + 2) / TS), icy = me.g && (tileAt(Math.floor((me.x + 10) / TS), foot) === 17);
    me.vx += (target - me.vx) * Math.min(1, dt * (icy ? 1.8 : me.g ? 18 : 8));
    if (Math.abs(me.vx) < 3) me.vx = 0;
    if (target) me.f = Math.sign(target);

    // jumping: buffered presses + a little coyote time so jumps never get eaten
    const pressed = J && !jumpHeld; jumpHeld = J;
    if (pressed) me.jumpBuf = now;
    if (me.g) { me.lastGround = now; me.jumps = 0; }
    if (now - me.jumpBuf < 120) {
      if (me.jumps === 0 && now - me.lastGround < 100) { me.vy = -520; me.jumps = 1; me.jumpBuf = 0; me.lastGround = 0; SND.jump(); dust(me.x + 10, me.y + 30, 3); }
      else if (pressed && worn.back === 240 && me.jumps < 2) { me.vy = -470; me.jumps = 2; me.jumpBuf = 0; SND.jump(); dust(me.x + 10, me.y + 28, 6, '230,228,220'); }
    }
    if (!J && me.vy < -200) me.vy += 1600 * dt;       // short hop when the key is released early
    me.vy = Math.min(820, me.vy + 1500 * dt);

    me.x += me.vx * dt;
    if (rectHits(me.x, me.y, me.w, me.h)) { me.x = me.vx > 0 ? Math.floor((me.x + me.w - EPS) / TS) * TS - me.w : (Math.floor(me.x / TS) + 1) * TS; me.vx = 0; }
    const prevBottom = me.y + me.h, fall = me.vy, was = me.g;
    me.y += me.vy * dt;
    if (rectHits(me.x, me.y, me.w, me.h)) {
      me.y = me.vy > 0 ? Math.floor((me.y + me.h - EPS) / TS) * TS - me.h : (Math.floor(me.y / TS) + 1) * TS;
      me.vy = 0;
    } else if (me.vy > 0 && !D) {                      // one-way platforms
      const ty = Math.floor((me.y + me.h - EPS) / TS);
      if (prevBottom <= ty * TS + .5 && platformRow(ty)) { me.y = ty * TS - me.h; me.vy = 0; }
    }
    me.g = me.vy >= 0 && (rectHits(me.x, me.y + 1, me.w, me.h) || (!D && Math.abs((me.y + me.h) / TS - Math.round((me.y + me.h) / TS)) < .02 && platformRow(Math.round((me.y + me.h) / TS))));
    if (me.g && !was && fall > 260) { SND.land(); dust(me.x + 10, me.y + 30, 4 + Math.min(8, fall / 90)); }
    if (me.g && Math.abs(me.vx) > 60 && now - stepAt > 230) { stepAt = now; SND.step(); }

    // hazards: spikes kill, lava burns (three touches and you're gone); health slowly comes back
    let hz = null;
    for (let ty = Math.floor((me.y - 1) / TS); ty <= Math.floor((me.y + me.h) / TS); ty++)
      for (let tx = Math.floor((me.x - 1) / TS); tx <= Math.floor((me.x + me.w) / TS); tx++) {
        const it = ITEMS[tileAt(tx, ty)];
        if (it?.kill) { const sx = tx * TS, sy = ty * TS + 6; if (me.x < sx + TS && me.x + me.w > sx && me.y < sy + TS && me.y + me.h > sy) hz = 'kill'; }
        else if (it?.hurt && !hz) hz = 'lava';
      }
    if (hz === 'kill') die();
    else if (hz === 'lava' && now - me.hurtT > 500) { me.hp -= 34; me.vy = -480; me.hurtT = now; cam.shake = 3; SND.hurt(); burst(me.x + 10, me.y + 28, '#f0761a', 9); if (me.hp <= 0) die(); }
    else if (now - me.hurtT > 3000) me.hp = Math.min(100, me.hp + 25 * dt);
    if (me.y > H * TS) die();
  }
  me.walk += Math.abs(me.vx) * dt * .045;

  // remote players: smooth toward target
  for (const p of Object.values(others)) {
    const k = p.ghost && performance.now() - p.ghost < 1200 ? 1 : Math.min(1, dt * 14);
    p.x += (p.tx - p.x) * k; p.y += (p.ty - p.y) * k; p.walk += Math.abs(p.vx) * dt * .045;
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
function worldMouse() { return { x: mouse.x + cam.x, y: mouse.y + cam.y }; }
function actAtMouse() { lastAct = performance.now(); const w = worldMouse(); act(Math.floor(w.x / TS), Math.floor(w.y / TS)); }
// The Use button (touch): works on the block in front of you, or below you while the pad is held down.
function useAhead() {
  lastAct = performance.now(); if (!world || me.dead) return;
  const x = Math.floor((me.x + 10) / TS), y = Math.floor((me.y + 15) / TS), it = ITEMS[selected], hit = !selected || selected === WRENCH || it.type === 'wear', near = (tx) => Math.floor(((me.f > 0 ? me.x + 20 : me.x) + me.f * 6) / TS) === tx ? tx : x + me.f;
  const f = near(x + me.f), any = (a, b) => tileAt(a, b) || world.trees[b * W + a], spots = keys.down ? [[x, y + 1]] : [[f, y], [f, y + 1], [f, y - 1]];
  const t = spots.find(([a, b]) => (hit ? any(a, b) : it.type === 'seed' ? !tileAt(a, b) : !any(a, b))) || (hit && world.bg[y * W + f] ? [f, y] : spots[0]);
  if (hit && selected !== WRENCH) for (const p of Object.values(others)) if (Math.abs(p.x - me.x - me.f * 24) < 26 && Math.abs(p.y - me.y) < 24 && !any(f, y)) return openPlayer(p);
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

cv.addEventListener('pointermove', (e) => {
  if (e.pointerType !== 'mouse' && e.pointerId !== mouse.id) return;
  setMouse(e); if (!world) return;
  const w = worldMouse(), tx = Math.floor(w.x / TS), ty = Math.floor(w.y / TS); hover = { x: tx, y: ty };
  const t = world.trees[ty * W + tx]; if (t) showTip(e, treeTip(t)); else hideTip();
});
cv.addEventListener('pointerleave', (e) => { if (e.pointerType === 'mouse') { hover = null; mouse.down = false; hideTip(); } });
cv.addEventListener('pointerdown', (e) => {
  const touch = e.pointerType !== 'mouse'; if (touch) { if (mouse.down) return; useTouch(); }
  setMouse(e); if (!world) return; mouse.id = e.pointerId;
  $('#chatin').blur();
  const w = worldMouse(); if (touch) { hover = { x: Math.floor(w.x / TS), y: Math.floor(w.y / TS) }; const t = world.trees[hover.y * W + hover.x]; if (t) showTip(e, treeTip(t)); else hideTip(); }
  const social = selected === 0 || selected === WRENCH || ITEMS[selected].type === 'wear';
  for (const p of Object.values(others)) if (social && w.x >= p.x - 4 && w.x <= p.x + 24 && w.y >= p.y - 12 && w.y <= p.y + 30) return openPlayer(p);
  if (!touch && w.x >= me.x && w.x <= me.x + 20 && w.y >= me.y - 12 && w.y <= me.y + 30 && (selected === WRENCH || (selected === 0 && w.y <= me.y + 12))) return openPlayer({ ...me, name: myName, worn });
  mouse.down = true; actAtMouse();
});
for (const ev of ['pointerup', 'pointercancel']) addEventListener(ev, (e) => { if (e.pointerId !== mouse.id) return; mouse.down = false; if (e.pointerType !== 'mouse') { mouse.id = null; setTimeout(() => { if (!mouse.down) { hover = null; hideTip(); } }, 900); } });
cv.addEventListener('contextmenu', (e) => e.preventDefault());
cv.addEventListener('wheel', (e) => { if (!world) return; const ids = invIds(); const k = ids.indexOf(selected) + Math.sign(e.deltaY); selectItem(ids[(k + ids.length) % ids.length]); }, { passive: true });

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
addEventListener('blur', () => { for (const k in keys) keys[k] = false; });

// ======================= TOUCH =======================
const isTouch = () => document.documentElement.classList.contains('touch');
function useTouch() { if (isTouch()) return; document.documentElement.classList.add('touch'); if (world) renderInv(); }
if (matchMedia('(pointer:coarse)').matches) document.documentElement.classList.add('touch');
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
