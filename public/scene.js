// Scene: camera, baked terrain chunks, lighting, sky and the draw loop.
const $ = (s) => document.querySelector(s);
const cv = $('#c'), screenG = cv.getContext('2d'), worldCv = document.createElement('canvas'), worldG = worldCv.getContext('2d'), litCv = document.createElement('canvas'), litG = litCv.getContext('2d');
let ctx = screenG;                             // whichever layer is being painted: sky and overlays on screen, blocks and players on their own layer
let userZoom = 1, baseZoom = 1.4;              // the player's own zoom, on top of what suits the screen
let DPR = 1, ZOOM = 1.4, VW = 0, VH = 0;       // VW/VH: size of the view in world units
function setZoom(z) { ZOOM = z; VW = innerWidth / z; VH = innerHeight / z; }
// Never so far out that the view is bigger than the world.
const minZoom = () => Math.max(baseZoom * .5, innerWidth / (W * TS), innerHeight / (H * TS)), maxZoom = () => Math.max(baseZoom * 2.2, minZoom());
const goalZoom = () => (typeof world !== 'undefined' && world ? clampZoom(baseZoom * userZoom) : baseZoom);
const clampZoom = (z) => Math.min(maxZoom(), Math.max(minZoom(), z));
function zoomBy(f) { userZoom = clampZoom(clampZoom(baseZoom * userZoom) * f) / baseZoom; }
function easeZoom() {                          // glide to the chosen zoom, keeping the player where they are on screen
  const goal = goalZoom(); if (ZOOM === goal) return;
  if (!world) return setZoom(goal);
  const px = me.x + 10, py = me.y + 15, fx = (px - cam.x) / VW, fy = (py - cam.y) / VH;
  setZoom(Math.abs(goal / ZOOM - 1) < .002 ? goal : ZOOM + (goal - ZOOM) * .22);
  cam.x = Math.max(0, Math.min(W * TS - VW, px - fx * VW)); cam.y = Math.max(-200, Math.min(H * TS - VH, py - fy * VH));
  mouse.x = mouse.cx / ZOOM; mouse.y = mouse.cy / ZOOM;
}
function resize() {
  const w = innerWidth, h = innerHeight; DPR = Math.min(2, devicePixelRatio || 1);
  const small = Math.min(w, h);
  baseZoom = small < 600 ? Math.max(.85, small / 385) : Math.max(1.45, Math.min(w / 880, h / 500));
  setZoom(goalZoom());
  for (const c of [cv, worldCv, litCv]) { c.width = w * DPR; c.height = h * DPR; } cv.style.width = w + 'px'; cv.style.height = h + 'px';
}
addEventListener('resize', resize); resize();
const cam = { x: 0, y: 0, shake: 0 };
let hover = null, demoWorld = null;
const DAY = 12 * 60 * 1000;                    // one in-game day
const isGlass = (id) => id === 7 || id === 17;
const famOf = (id) => (id === 5 ? 1 : id);

// The landscape behind the menus: a real generated world with a small homestead in it.
function menuWorld() {
  if (demoWorld) return demoWorld;
  const w = genWorld('', rng(90217)), put = (l, x, y, v) => (w[l][y * W + x] = v), g = w.door.y, X = w.door.x;
  w.fg[w.door.y * W + X] = 0;
  for (let x = X - 2; x <= X + 3; x++) { for (let y = g - 4; y <= g; y++) { put('bg', x, y, 21); put('fg', x, y, 0); delete w.trees[y * W + x]; } put('fg', x, g - 5, 6); }
  for (const y of [g - 4, g - 3, g - 2, g - 1, g]) { put('fg', X - 3, y, y > g - 2 ? 2 : 6); put('fg', X + 4, y, y > g - 2 ? 2 : 6); delete w.trees[y * W + X - 3]; delete w.trees[y * W + X + 4]; }
  for (const x of [X - 4, X - 3, X + 4, X + 5]) put('fg', x, g - 5, 6); for (let x = X - 1; x <= X + 2; x++) put('fg', x, g - 6, 6); put('fg', X + 4, g - 3, 7); put('fg', X - 3, g - 3, 7);
  put('fg', X, g, 8); put('fg', X + 2, g - 2, 25); put('fg', X - 1, g - 2, 24);
  for (let x = X + 7; x < X + 14; x += 2) { let y = 0; while (!SG.isSolid(w.fg[y * W + x])) y++; w.fg[(y - 1) * W + x] = 0; w.trees[(y - 1) * W + x] = { s: [26, 10, 5, 19][(x >> 1) % 4], t: 0 }; }
  return (demoWorld = w);
}
const scene = () => world || menuWorld();

// ======================= TERRAIN CHUNKS =======================
const CH = 5;
function touch(w, i) {                          // a block changed: rebake the chunks around it and relight
  const x = i % W, y = Math.floor(i / W); w._light = null; if (!w._chunks) return;
  for (const dx of [-1, 1]) for (const dy of [-1, 1]) { const c = w._chunks.get(Math.floor((x + dx) / CH) + ',' + Math.floor((y + dy) / CH)); if (c) c.stale = true; }
}
function nbr(w, layer, x, y) { return x < 0 || x >= W || y >= H ? -1 : y < 0 ? 0 : w[layer][y * W + x]; }
function sideState(id, n, layer, w, x, y) {
  if (n === -1 || famOf(n) === famOf(id)) return 0;
  if (layer === 'bg') return CONNECT.has(n) ? 4 : SG.isSolid(nbr(w, 'fg', x, y)) ? 0 : 1;
  if (!CONNECT.has(n)) return 1;
  const a = PRIO[id], b = PRIO[n]; if (a === undefined) return 4; if (b === undefined) return n === 7 ? 4 : 3; return a > b ? 2 : 3;
}
function stampAt(g, w, layer, id, x, y) {
  const st = (dx, dy) => sideState(id, nbr(w, layer, x + dx, y + dy), layer, w, x + dx, y + dy);
  const s = [st(0, -1), st(1, 0), st(0, 1), st(-1, 0)], open = (dx, dy) => { const q = st(dx, dy); return q === 1 || q === 2; };
  const diag = (!s[0] && !s[3] && open(-1, -1) ? 1 : 0) | (!s[0] && !s[1] && open(1, -1) ? 2 : 0) | (!s[2] && !s[1] && open(1, 1) ? 4 : 0) | (!s[2] && !s[3] && open(-1, 1) ? 8 : 0);
  stampTile(g, id, x, y, s, diag);
}
// Terrain is composed on a plain memory canvas and handed to the graphics card once, finished.
const CPX = CH * 64 + 4, bakeCv = canvas(CPX), bakeG = bakeCv.getContext('2d', { willReadFrequently: true });
let shadowCv = null;
function tileShadow() {                         // what one solid block casts on the wall behind it
  if (shadowCv) return shadowCv; shadowCv = canvas(160); const g = shadowCv.getContext('2d', { willReadFrequently: true });
  g.shadowColor = 'rgba(0,0,0,.85)'; g.shadowBlur = 26; g.shadowOffsetX = 5; g.shadowOffsetY = 9; g.fillStyle = '#0b0807'; g.fillRect(48, 48, 64, 64); return shadowCv;
}
const opaque = (id) => SG.isSolid(id) && CONNECT.has(id) && id !== 7;
const around = (w, x, y, test) => { for (let b = -1; b <= 1; b++) for (let a = -1; a <= 1; a++) { const X = x + a, Y = y + b; if (X >= 0 && Y >= 0 && X < W && Y < H && test(Y * W + X)) return true; } return false; };
function bakeChunk(w, cx, cy) {
  const g = bakeG; g.setTransform(1, 0, 0, 1, 0, 0); g.clearRect(0, 0, CPX, CPX); g.translate(2 - cx * CH * 64, 2 - cy * CH * 64);   // 2px of overlap hides the joins
  const x0 = Math.max(0, cx * CH - 1), x1 = Math.min(W - 1, cx * CH + CH), y0 = Math.max(0, cy * CH - 1), y1 = Math.min(H - 1, cy * CH + CH), tiles = []; let any = 0;
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) { const b = w.bg[y * W + x], f = w.fg[y * W + x]; if (b && around(w, x, y, (i) => !opaque(w.fg[i]))) stampAt(g, w, 'bg', b, x, y);   // a wall buried in solid ground is never seen
     if (f) tiles.push([f, x, y]); any ||= b || f; }
  if (!any) return null;
  g.save(); g.globalCompositeOperation = 'source-atop'; const sh = tileShadow();
  for (const [f, x, y] of tiles) if (opaque(f) && around(w, x, y, (i) => w.bg[i] && !opaque(w.fg[i]))) g.drawImage(sh, x * 64 - 48, y * 64 - 48); g.restore();
  tiles.sort((a, b) => (PRIO[a[0]] ?? 9) - (PRIO[b[0]] ?? 9));
  for (const [f, x, y] of tiles) if (CONNECT.has(f)) stampAt(g, w, 'fg', f, x, y);
  for (const [f, x, y] of tiles) {
    if (f === 5 && !SG.isSolid(nbr(w, 'fg', x, y - 1))) g.drawImage(turf(Math.floor(hash01(x, y, 2) * 4)), x * 64, y * 64 - 14);
    if (OBJ[f]) g.drawImage(objImg(f), x * 64, y * 64 - 32, 64, 96);
  }
  const c = canvas(CPX); c.getContext('2d').drawImage(bakeCv, 0, 0); return c;
}
// Draws the visible terrain. Sections are baked a few milliseconds per frame so nothing ever stalls: an outdated one
// stays up until its replacement is ready, and a missing one shows plain textures for a moment.
const BAKE_MS = 5, KEEP = 170; let bakeCost = 0, aheadAt = 0, terrainBusy = true;
function drawTerrain(w, x0, y0, x1, y1) {
  const m = (w._chunks ||= new Map()), t0 = performance.now(), CS = CH * TS, ax = Math.floor(x0 / CH), bx = Math.floor(x1 / CH), ay = Math.floor(y0 / CH), by = Math.floor(y1 / CH), missing = []; let baked = 0;
  const room = () => !baked || performance.now() - t0 < BAKE_MS, bake = (cx, cy, k) => { baked++; const t = performance.now(), e = { cv: bakeChunk(w, cx, cy), stale: false }; m.set(k, e); bakeCost += (performance.now() - t - bakeCost) * .2; return e; };
  for (let cy = ay; cy <= by; cy++) for (let cx = ax; cx <= bx; cx++) {
    const k = cx + ',' + cy; let e = m.get(k); if (!e) { missing.push([cx, cy, k]); continue; }
    if (e.stale && room()) e = bake(cx, cy, k); else { m.delete(k); m.set(k, e); }     // most recently seen last
    if (e.cv) ctx.drawImage(e.cv, cx * CS - 1, cy * CS - 1, CS + 2, CS + 2);
  }
  terrainBusy = missing.length > 0; const mx = (ax + bx) / 2, my = (ay + by) / 2; missing.sort((p, q) => Math.hypot(p[0] - mx, p[1] - my) - Math.hypot(q[0] - mx, q[1] - my));   // from the middle out
  for (const [cx, cy, k] of missing) { if (room()) { const e = bake(cx, cy, k); if (e.cv) ctx.drawImage(e.cv, cx * CS - 1, cy * CS - 1, CS + 2, CS + 2); } else roughChunk(w, cx, cy); }
  if (!baked && t0 - aheadAt > bakeCost * 8) ahead: for (let cy = Math.max(0, ay - 1); cy <= Math.min(Math.ceil(H / CH) - 1, by + 1); cy++) for (let cx = Math.max(0, ax - 1); cx <= Math.min(Math.ceil(W / CH) - 1, bx + 1); cx++) if (!m.has(cx + ',' + cy)) { bake(cx, cy, cx + ',' + cy); aheadAt = t0; break ahead; }   // get the next ones ready
  const keep = Math.max(KEEP, (bx - ax + 3) * (by - ay + 3)); while (m.size > keep) m.delete(m.keys().next().value);
}
function roughChunk(w, cx, cy) {
  for (let y = cy * CH; y < Math.min(H, cy * CH + CH); y++) for (let x = cx * CH; x < Math.min(W, cx * CH + CH); x++) {
    const id = w.fg[y * W + x] || w.bg[y * W + x]; if (!CONNECT.has(id) || id === 7) continue; const tex = matCache[famOf(id)];
    if (tex) ctx.drawImage(tex, (x & 3) * 64, (y & 3) * 64, 64, 64, x * TS, y * TS, TS + .5, TS + .5); else { ctx.fillStyle = shade(ITEMS[id].col, -.4); ctx.fillRect(x * TS, y * TS, TS + .5, TS + .5); }
  }
}

// ======================= LIGHT =======================
const LP = 6, LPT = 10, LWID = W + LP * 2, LHEI = H + LPT + LP, lightCv = canvas(LWID, LHEI), lightG = lightCv.getContext('2d');
function lightField(w) {
  if (w._light) return w._light;
  const N = W * H, f = [0, 1, 2, 3].map(() => new Float32Array(N)), sunAtt = new Float32Array(N), lampAtt = new Float32Array(N);
  for (let i = 0; i < N; i++) {
    const id = w.fg[i], solid = SG.isSolid(id) && !isGlass(id); sunAtt[i] = solid ? .125 : .055; lampAtt[i] = solid ? .7 : .85; if (!w.bg[i] && !solid) f[0][i] = 1;
    const l = ITEMS[id]?.light; if (l) { f[1][i] = l[0]; f[2][i] = l[1]; f[3][i] = l[2]; }
  }
  // Sunlight falls off by a fixed step; lamplight by a fraction, which keeps its colour as it fades.
  const sun = (v, i) => v - sunAtt[i], lamp = (v, i) => v * lampAtt[i];
  for (const a of f) for (let pass = 0, dim = a === f[0] ? sun : lamp; pass < 4; pass++) {
    for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const i = y * W + x; let v = a[i]; if (x) v = Math.max(v, dim(a[i - 1], i)); if (y) v = Math.max(v, dim(a[i - W], i)); a[i] = v; }
    for (let y = H - 1; y >= 0; y--) for (let x = W - 1; x >= 0; x--) { const i = y * W + x; let v = a[i]; if (x < W - 1) v = Math.max(v, dim(a[i + 1], i)); if (y < H - 1) v = Math.max(v, dim(a[i + W], i)); a[i] = v; }
  }
  return (w._light = { f, sun: null });
}
const SKY = [                                   // phase, sunlight, sky top / middle / horizon
  [0, [.95, .7, .58], '#4a6390', '#c08f86', '#f2bd92'], [.09, [1, .95, .86], '#4a88ba', '#93bed3', '#dfe4d3'], [.34, [1, 1, .97], '#3a7db5', '#7fb3d2', '#cfe0dd'],
  [.56, [1, .94, .82], '#4681b2', '#9bbdca', '#ead8b4'], [.66, [.98, .64, .46], '#5a5686', '#c47a68', '#f6ad6c'], [.74, [.42, .48, .7], '#39477a', '#5669a0', '#7f92bd'], [.94, [.42, .48, .7], '#39477a', '#5669a0', '#7f92bd'], [1, [.95, .7, .58], '#4a6390', '#c08f86', '#f2bd92'],
];
function daylight(clock) {
  const t = world ? (clock / DAY) % 1 : .5; let i = 0; while (i < SKY.length - 2 && SKY[i + 1][0] < t) i++;
  const a = SKY[i], b = SKY[i + 1], k = clamp((t - a[0]) / (b[0] - a[0]));
  return { t, sun: a[1].map((v, n) => v + (b[1][n] - v) * k), top: mix(a[2], b[2], k), mid: mix(a[3], b[3], k), low: mix(a[4], b[4], k) };
}
function paintLight(w, day) {
  const L = lightField(w), key = day.sun.map((v) => v.toFixed(2)).join();
  if (L.sun !== key) {
    L.sun = key; const im = L.img || (L.img = lightG.createImageData(LWID, LHEI)), [S, R, G, B] = L.f, amb = [.23, .22, .26];
    for (let y = 0; y < LHEI; y++) for (let x = 0; x < LWID; x++) {
      const wx = clamp(x - LP, 0, W - 1), wy = clamp(y - LPT, 0, H - 1), i = wy * W + wx, k = (y * LWID + x) * 4, s = y < LPT ? 1 : S[i], q = s * s * .35 + s * .65;
      for (let c = 0; c < 3; c++) im.data[k + c] = Math.min(255, (amb[c] + q * day.sun[c] + [R, G, B][c][i] * .95) * 255); im.data[k + 3] = 255;
    }
  }
  lightG.globalCompositeOperation = 'source-over'; lightG.putImageData(L.img, 0, 0);
  if (world && !me.dead) {                      // a little light travels with the player so caves stay readable
    const x = (me.x + 10) / TS + LP, y = (me.y + 12) / TS + LPT, r = lightG.createRadialGradient(x, y, 0, x, y, 6); r.addColorStop(0, 'rgb(96,82,62)'); r.addColorStop(.5, 'rgb(40,34,26)'); r.addColorStop(1, 'rgb(0,0,0)');
    lightG.globalCompositeOperation = 'lighter'; lightG.fillStyle = r; lightG.fillRect(x - 7, y - 7, 14, 14);
  }
}

// ======================= SKY =======================
const RW = 1024, RH = 340;
let ridges = null, clouds = null;
function buildSky() {
  const strip = (seed, base, amp, cols, haze, snow) => {
    const c = canvas(RW, RH), g = c.getContext('2d'), im = g.createImageData(RW, RH), line = fbm(seed, 5, 6, 1), f = fbm(seed + 9, 12, 5), dk = hexRGB(cols[0]), lt = hexRGB(cols[1]), hz = hexRGB('#b9cdd3');
    for (let x = 0; x < RW; x++) {
      const u = x / RW, top = base - Math.pow(line(u, 0), 1.25) * amp;
      for (let y = Math.max(0, Math.floor(top)); y < RH; y++) {
        const d = y - top, v = y / RW, k = clamp(.5 + (f(u + d * .0006, v * 1.6) - f(u + .012 + d * .0006, v * 1.6 + .01)) * 6), i = (y * RW + x) * 4, h = clamp(haze + (y / RH) * .5), sn = snow && d < snow * (.4 + f(u, v) * 1.5) ? .8 : 0;
        for (let n = 0; n < 3; n++) { let q = dk[n] + (lt[n] - dk[n]) * k; q += (238 - 60 * (1 - k) - q) * sn; im.data[i + n] = q + (hz[n] - q) * h; } im.data[i + 3] = clamp(d + 1) * 255;
      }
    }
    g.putImageData(im, 0, 0); return c;
  };
  const wood = canvas(RW, RH), g = wood.getContext('2d'), line = fbm(77, 4, 4, 1), r = rng(91), trees = [];
  for (let i = 0; i < 900; i++) { const x = r() * RW, z = r(); trees.push([x, z, 230 - line(x / RW, 0) * 120 + z * 70]); }
  trees.sort((a, b) => a[1] - b[1]);
  g.fillStyle = '#5b7560'; g.beginPath(); g.moveTo(0, RH); for (let x = 0; x <= RW; x += 4) g.lineTo(x, 236 - line(x / RW, 0) * 120); g.lineTo(RW, RH); g.fill();
  for (const [x, z, y] of trees) for (const ox of [-RW, 0, RW]) {
    const h = 16 + z * 20 + hash01(x | 0, 3) * 12, w = h * .27, col = mix(mix('#8fa79b', '#4a6a4c', z), '#6d7a48', hash01(x | 0, 7) * .3); if (x + ox < -20 || x + ox > RW + 20) continue;
    for (let k = 0; k < 4; k++) { const yy = y - h * (.12 + k * .2), ww = w * (1 - k * .2); poly(g, [[x + ox - ww, yy], [x + ox, yy - h * .36], [x + ox + ww, yy], [x + ox, yy + 2]]); g.fillStyle = shade(col, -.2 + k * .07); g.fill(); poly(g, [[x + ox - ww, yy], [x + ox, yy - h * .36], [x + ox - ww * .1, yy + 1]]); g.fillStyle = shade(col, .06 + k * .05); g.fill(); }
  }
  const fade = g.createLinearGradient(0, 170, 0, RH); fade.addColorStop(0, 'rgba(47,64,44,0)'); fade.addColorStop(.85, '#2f402c'); g.fillStyle = fade; g.globalCompositeOperation = 'source-atop'; g.fillRect(0, 0, RW, RH);
  ridges = [[strip(301, 250, 250, ['#66788d', '#9aa8b2'], .42, 26), .06, .5], [strip(317, 268, 215, ['#53685f', '#8a9a7c'], .22, 0), .14, .56], [wood, .28, .6]];
  clouds = Array.from({ length: 5 }, (_, q) => {
    const w = 380, h = 170, c = canvas(w, h), k = c.getContext('2d'), im = k.createImageData(w, h), n = fbm(500 + q * 7, 4, 6), big = fbm(540 + q, 3, 3), W2 = 150 + (q % 3) * 18;
    const den = (x, y) => { const e = (x - w / 2) / W2, top = 118 - (1 - e * e) * 74 * (.35 + big(x / w, .3)), a = n(x / w, y / w), bil = 1 - Math.abs(a * 2 - 1); return Math.min(smooth(1, .55, Math.abs(e)) * 1.1, (y - top) / 34, (136 - y) / 13) + (bil - .86) * 2.5; };
    for (let y = 0; y < h; y++) for (let x = 0; x < w; x++) { const d = den(x, y); if (d <= 0) continue; const s = clamp(.62 + (d - den(x - 5, y - 8)) * .6 - (y - 60) / h * .5); im.data.set([168 + s * 87, 180 + s * 73, 196 + s * 56, clamp(d * 1.7) * 240], (y * w + x) * 4); }
    k.putImageData(im, 0, 0); return c;
  });
}
function drawSky(now, day) {
  if (!ridges) buildSky();
  const g = ctx.createLinearGradient(0, 0, 0, VH * .85); g.addColorStop(0, day.top); g.addColorStop(.55, day.mid); g.addColorStop(1, day.low); ctx.fillStyle = g; ctx.fillRect(0, 0, VW, VH);
  const night = clamp((.72 - day.sun[0]) / .3), hz = 24 * TS - cam.y;
  if (night > 0) for (let i = 0; i < 110; i++) { ctx.globalAlpha = night * (.35 + hash01(i, 5) * .65) * (.75 + Math.sin(now / 700 + i) * .25); ctx.fillStyle = '#fff'; const s = hash01(i, 6) > .92 ? 1.6 : .8; ctx.fillRect(hash01(i, 1) * VW, hash01(i, 2) * VH * .7, s, s); } ctx.globalAlpha = 1;
  const arc = (p, r, core, glow) => { if (p < 0 || p > 1) return; const x = VW * (.08 + p * .84), y = VH * .52 - Math.sin(p * Math.PI) * VH * .42, a = ctx.createRadialGradient(x, y, r * .5, x, y, r * 7); a.addColorStop(0, glow); a.addColorStop(1, 'rgba(255,240,200,0)'); ctx.fillStyle = a; ctx.fillRect(x - r * 7, y - r * 7, r * 14, r * 14); ctx.beginPath(); ctx.arc(x, y, r, 0, 7); ctx.fillStyle = core; ctx.fill(); return [x, y]; };
  arc((day.t + .03) / .74, 15, '#fff8e2', 'rgba(255,236,186,.6)');
  const mn = arc(((day.t - .72 + 1) % 1) / .28, 11, '#eef0ea', 'rgba(210,222,255,.3)'); if (mn && night) { ctx.fillStyle = 'rgba(140,150,170,.4)'; for (const [a, b, r] of [[-3, -2, 2.6], [3, 3, 2], [4, -4, 1.4], [-2, 5, 1.5]]) { ctx.beginPath(); ctx.arc(mn[0] + a, mn[1] + b, r, 0, 7); ctx.fill(); } }
  const cloud = (i, par, sc, y, al) => { const span = VW + 460, x = ((hash01(i, 11) * span + now * .0035 * (.6 + par * 4) - cam.x * par) % span + span) % span - 260, im = clouds[i % 5]; ctx.globalAlpha = al; ctx.drawImage(im, x, y + (hz - VH * .6) * par, 380 * sc, 170 * sc); ctx.globalAlpha = 1; };
  for (let i = 0; i < 4; i++) cloud(i, .03, .42 + hash01(i, 12) * .2, VH * (.16 + hash01(i, 13) * .2), .7);
  ridges.forEach(([im, par, at], n) => {
    const sc = .95, w = RW * sc, y = VH * at + (hz - VH * at) * par - RH * sc * .62; let x = -((cam.x * par) % w); if (x > 0) x -= w;
    for (; x < VW; x += w) ctx.drawImage(im, x, y, w + .5, RH * sc); if (y + RH * sc < VH) { ctx.fillStyle = im._foot ||= (() => { const d = im.getContext('2d').getImageData(300, RH - 2, 1, 1).data; return `rgb(${d[0]},${d[1]},${d[2]})`; })(); ctx.fillRect(0, y + RH * sc - 1, VW, VH); }
    if (n === 0) for (let i = 4; i < 9; i++) cloud(i, .09, .6 + hash01(i, 12) * .4, VH * (.02 + hash01(i, 13) * .24), .92);
  });
}

// ======================= EFFECTS =======================
const particles = [], floaters = [], dmg = {};
function debris(cx, cy, id, n) {                // chips torn out of the block's own texture
  const im = CONNECT.has(id) ? (id === 3 ? lavaImg() : id === 7 ? null : matImg(id)) : null;
  for (let i = 0; i < n; i++) particles.push({ k: 'chip', im, col: ITEMS[id]?.col || '#8a7a66', sx: Math.random() * 230, sy: Math.random() * 230, x: cx + (Math.random() - .5) * 20, y: cy + (Math.random() - .5) * 20, vx: (Math.random() - .5) * 210, vy: -40 - Math.random() * 190, rot: Math.random() * 6, vr: (Math.random() - .5) * 14, s: 2.2 + Math.random() * 3.6, life: 0, max: .7 + Math.random() * .7 });
}
function burst(x, y, col, n) { for (let i = 0; i < n; i++) particles.push({ k: 'chip', col, x, y, vx: (Math.random() - .5) * 230, vy: -Math.random() * 230 - 30, rot: 0, vr: 6, s: 1.6 + Math.random() * 2.4, life: 0, max: .5 + Math.random() * .5 }); }
function dust(x, y, n = 6, col = '190,170,140') { for (let i = 0; i < n; i++) particles.push({ k: 'dust', col, x: x + (Math.random() - .5) * 20, y: y + (Math.random() - .5) * 10, vx: (Math.random() - .5) * 46, vy: -6 - Math.random() * 18, s: 3 + Math.random() * 5, life: 0, max: .45 + Math.random() * .4 }); }
function glint(x, y, n = 6) { for (let i = 0; i < n; i++) particles.push({ k: 'glint', x: x + (Math.random() - .5) * 14, y: y + (Math.random() - .5) * 14, vx: (Math.random() - .5) * 60, vy: -20 - Math.random() * 40, s: 1.4 + Math.random() * 1.6, life: 0, max: .5 + Math.random() * .3 }); }
function floatText(x, y, text, col = '#f4ead6') { floaters.push({ x, y: y - floaters.filter((f) => f.age < .3).length * 11, text, col, age: 0 }); }
let crackImgs = null;
function cracks(x, y, f, v) {
  if (!crackImgs) crackImgs = Array.from({ length: 8 }, (_, k) => {
    const c = canvas(64), g = c.getContext('2d'), r = rng(40 + (k >> 2)), st = (k & 3) + 1; g.lineCap = 'round';
    const go = (x, y, a, len, w) => { g.lineWidth = w; g.beginPath(); g.moveTo(x, y); while (len > 0) { a += (r() - .5) * 1.1; x += Math.cos(a) * 5; y += Math.sin(a) * 5; g.lineTo(x, y); len -= 5; if (r() < .2) { g.stroke(); go(x, y, a + (r() < .5 ? .9 : -.9), len * .5, w * .65); g.lineWidth = w; g.beginPath(); g.moveTo(x, y); } } g.stroke(); };
    for (const [col, off] of [['rgba(255,240,215,.35)', 1.2], ['rgba(12,7,6,.9)', 0]]) { const rr0 = rng(40 + (k >> 2)); g.strokeStyle = col; g.save(); g.translate(off, off); for (let i = 0; i < st + 2; i++) go(32 + (rr0() - .5) * 8, 32 + (rr0() - .5) * 8, i * 6.283 / (st + 2) + rr0(), 12 + st * 6, 1.4 + st * .35); g.restore(); }
    return c;
  });
  ctx.drawImage(crackImgs[(v & 1) * 4 + Math.min(3, Math.floor(f * 4))], x, y, 32, 32);
}

// ======================= DRAW LOOP =======================
function label(t, x, y, size, col, align = 'center') { ctx.font = `700 ${size}px 'Alegreya Sans', sans-serif`; ctx.textAlign = align; ctx.lineJoin = 'round'; ctx.lineWidth = 2.6; ctx.strokeStyle = 'rgba(16,10,8,.78)'; ctx.strokeText(t, x, y); ctx.fillStyle = col; ctx.fillText(t, x, y); }
const glow = (x, y, r, rgb, a) => { const g = ctx.createRadialGradient(x, y, 0, x, y, r); g.addColorStop(0, `rgba(${rgb},${a})`); g.addColorStop(1, `rgba(${rgb},0)`); ctx.fillStyle = g; ctx.fillRect(x - r, y - r, r * 2, r * 2); };
const onCard = (im) => { const c = canvas(im.width, im.height); c.getContext('2d').drawImage(im, 0, 0); return c; };   // a copy that stays on the graphics card, for anything drawn many times a frame
let lavaPat = null;

function render(now) {
  easeZoom();
  const w = scene(), clock = sNow(), day = daylight(clock);
  if (!world) { const X = w.door.x * TS + 16, Y = w.door.y * TS; cam.x = X - VW * (VW > 620 ? .17 : .5) + Math.sin(now / 16000) * 26; cam.y = Y - VH * (VW > 620 ? .6 : .82); if (isOpen('menuScreen')) { cam.x += 900; cam.y = Y - VH * 1.02; } }   // the world browser looks out over the hills
  for (const g of [screenG, worldG]) { g.setTransform(DPR * ZOOM, 0, 0, DPR * ZOOM, 0, 0); g.imageSmoothingQuality = 'high'; }
  ctx = screenG; drawSky(now, day); ctx.globalCompositeOperation = 'multiply'; ctx.fillStyle = `rgb(${day.sun.map((v) => v * 255 | 0)})`; ctx.fillRect(0, 0, VW, VH); ctx.globalCompositeOperation = 'source-over';
  ctx = worldG; ctx.clearRect(0, 0, VW, VH);
  const sh = cam.shake > .1 ? cam.shake : 0, px = 1 / (DPR * ZOOM), snap = (v) => (world ? Math.round(v / px) * px : v), ox = snap(cam.x + (Math.random() - .5) * sh), oy = snap(cam.y + (Math.random() - .5) * sh);   // the slow drift behind the menus moves by less than a pixel at a time
  ctx.save(); ctx.translate(-ox, -oy);
  const x0 = Math.max(0, Math.floor(cam.x / TS)), x1 = Math.min(W - 1, Math.floor((cam.x + VW) / TS)), y0 = Math.max(0, Math.floor(cam.y / TS)), y1 = Math.min(H - 1, Math.floor((cam.y + VH) / TS) + 1);
  drawTerrain(w, x0, y0, x1, y1);

  // things that move: lava, trees, wild grass
  const lights = [], lava = [];
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) {
    const i = y * W + x, f = w.fg[i];
    if (f === 3) lava.push([x, y]); if (f === 24 || f === 25 || f === 27 || f === 12) lights.push([f, x, y]);
    if (f === 5 && !w.fg[i - W] && !w.trees[i - W]) for (let k = 0; k < 4; k++) {
      const h = hash01(x, k, 4); if (h < .35) continue; const gx = x * TS + k * 8 + h * 7, bend = Math.sin(now / 900 + gx * .05) * 2.2 + Math.sin(now / 370 + gx) * .5, L = 5 + h * 8;
      ctx.strokeStyle = h > .8 ? '#93ae4c' : h > .58 ? '#5f8433' : '#3f6325'; ctx.lineWidth = 1.1; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(gx, y * TS + 1); ctx.quadraticCurveTo(gx, y * TS - L * .6, gx + bend, y * TS - L); ctx.stroke();
    }
  }
  if (lava.length) {
    lavaPat ||= ctx.createPattern(onCard(lavaImg()), 'repeat'); ctx.save(); ctx.scale(.5, .5); const dx = Math.sin(now / 5200) * 26 + now / 260, dy = Math.sin(now / 3100) * 10; ctx.translate(dx, dy); ctx.fillStyle = lavaPat;
    for (const [x, y] of lava) { ctx.globalAlpha = .62 + Math.sin(now / 900 + x * .9 + y) * .16; const o = w.fg[(y - 1) * W + x] !== 3 ? 5 + Math.sin(now / 480 + x) * 2 : 0; ctx.fillRect(x * 64 - dx, y * 64 - dy + o, 64, 64 - o); } ctx.restore();
    if (world && Math.random() < .12) { const [x, y] = lava[Math.floor(Math.random() * lava.length)]; if (!w.fg[(y - 1) * W + x]) particles.push({ k: 'ember', x: x * TS + Math.random() * 32, y: y * TS, vx: (Math.random() - .5) * 14, vy: -24 - Math.random() * 30, s: 1.3, life: 0, max: 1.4 }); }
  }
  for (let y = y0; y <= Math.min(H - 1, y1 + 1); y++) for (let x = Math.max(0, x0 - 1); x <= Math.min(W - 1, x1 + 1); x++) { const t = w.trees[y * W + x]; if (t) drawTree(ctx, t, x, y, now, clock); }
  for (const k in dmg) { const d = dmg[k]; if (now - d.t > 5000) { delete dmg[k]; continue; } cracks((k % W) * TS, Math.floor(k / W) * TS, d.h / d.hp, +k); }

  if (world) {
    for (const d of Object.values(world.drops)) {
      const q = d.t0 ? Math.min(1, (now - d.t0) / 480) : 1, b = q < 1 ? -Math.abs(Math.sin(q * 6.2832 * .75)) * 15 * (1 - q) : Math.sin(now / 420 + d.id) * 1.8; ctx.fillStyle = 'rgba(0,0,0,.3)'; ctx.beginPath(); ctx.ellipse(d.x, d.y + 12, 6, 1.6, 0, 0, 7); ctx.fill();
      if (d.item === 'gem') drawGem(ctx, d.x, d.y + b + 2, 13, d.n, Math.cos(now / 380 + d.id)); else { ctx.save(); ctx.translate(d.x, d.y + b); ctx.shadowColor = 'rgba(0,0,0,.45)'; ctx.shadowBlur = 5 * DPR; drawIcon(ctx, d.item, -8.5, -8.5, 17); ctx.restore(); }
    }
    for (const p of Object.values(others)) { if (p.ghost && now - p.ghost < 1200) drawGhost(p, p.gx, p.gy, now - p.ghost, now); else drawAvatar(ctx, p, now); }
    if (me.dead) drawGhost({ ...me, worn, name: myName }, me.deadAt.x, me.deadAt.y, now - me.dead, now); else { if (now - me.hurtT < 300 && Math.floor(now / 60) % 2) ctx.globalAlpha = .55; drawAvatar(ctx, { ...me, worn, name: myName }, now); ctx.globalAlpha = 1; }
  }
  for (const p of particles) if (p.k === 'chip') { ctx.save(); ctx.globalAlpha = Math.min(1, (1 - p.life / p.max) * 2.2); ctx.translate(p.x, p.y); ctx.rotate(p.rot); if (p.im) ctx.drawImage(p.im, p.sx, p.sy, 14, 14, -p.s / 2, -p.s / 2, p.s, p.s); else { ctx.fillStyle = p.col; ctx.fillRect(-p.s / 2, -p.s / 2, p.s, p.s * .8); } ctx.restore(); }
  else if (p.k === 'fly') { const k = p.life / p.max, e = k * k, x = p.x + (p.who.x + 10 - p.x) * e, y = p.y + (p.who.y + 12 - p.y) * e, s = 1 - k * .5; if (p.item === 'gem') drawGem(ctx, x, y, 13 * s, p.n, 1); else drawIcon(ctx, p.item, x - 8.5 * s, y - 8.5 * s, 17 * s); }
  else if (p.k === 'dust') { const k = p.life / p.max; ctx.fillStyle = `rgba(${p.col},${.34 * (1 - k)})`; ctx.beginPath(); ctx.arc(p.x, p.y, p.s * (.6 + k), 0, 7); ctx.fill(); }

  // light the whole scene, then add what glows
  paintLight(w, day); ctx.restore();
  litG.setTransform(DPR * ZOOM, 0, 0, DPR * ZOOM, 0, 0); litG.globalCompositeOperation = 'copy'; litG.drawImage(lightCv, -LP * TS - ox, -LPT * TS - oy, LWID * TS, LHEI * TS);
  litG.setTransform(1, 0, 0, 1, 0, 0); litG.globalCompositeOperation = 'destination-in'; litG.drawImage(worldCv, 0, 0);      // only light what is there, never the sky behind it
  ctx.save(); ctx.setTransform(1, 0, 0, 1, 0, 0); ctx.globalCompositeOperation = 'multiply'; ctx.drawImage(litCv, 0, 0); ctx.restore();
  screenG.save(); screenG.setTransform(1, 0, 0, 1, 0, 0); screenG.drawImage(worldCv, 0, 0); screenG.restore();
  ctx = screenG; ctx.save(); ctx.translate(-ox, -oy);
  ctx.globalCompositeOperation = 'lighter';
  for (const [x, y] of lava) if (w.fg[(y - 1) * W + x] !== 3) glow(x * TS + 16, y * TS + 6, 46, '255,96,24', .2 + Math.sin(now / 600 + x) * .04);
  for (const [f, x, y] of lights) { const cx = x * TS + 16, cy = y * TS + 14; if (f === 24) glow(cx, cy - 4, 50, '255,150,60', .3 + Math.sin(now / 90 + x) * .03 + Math.sin(now / 41) * .02); else if (f === 25) glow(cx, cy + 4, 56, '255,190,100', .32); else if (f === 27) glow(cx, cy + 2, 30, '70,190,220', .3 + Math.sin(now / 1300 + x) * .08); else glow(cx, cy, 26, '60,200,230', .09 + Math.sin(now / 900 + x * 2 + y) * .05); }
  for (const p of particles) if (p.k === 'glint' || p.k === 'ember') { const a = 1 - p.life / p.max; glow(p.x, p.y, p.s * 3.2, p.k === 'ember' ? '255,130,40' : '255,226,150', a); ctx.fillStyle = `rgba(255,244,210,${a})`; ctx.fillRect(p.x - p.s / 3, p.y - p.s / 3, p.s * .66, p.s * .66); }
  const nt = clamp((.72 - day.sun[0]) / .3); if (nt > .2) for (let i = 0; i < 16; i++) { const fx = hash01(i, 21) * W * TS + Math.sin(now / 2100 + i * 2) * 40, fy = (17 + hash01(i, 22) * 9) * TS + Math.sin(now / 1500 + i) * 26; if (fx > cam.x && fx < cam.x + VW) glow(fx, fy, 7, '200,230,110', nt * .5 * Math.max(0, Math.sin(now / 760 + i * 3))); }
  ctx.globalCompositeOperation = 'source-over';
  for (const [f, x, y] of lights) if (f === 24) flame(ctx, x * TS + 16, y * TS + 12, .95, now + x * 77);

  if (world) drawOverlay(now, day);
  ctx.restore();
}
function drawOverlay(now) {
  if (hover) {
    const ok = inRange(hover.x, hover.y), X = hover.x * TS, Y = hover.y * TS, q = 8; ctx.strokeStyle = ok ? 'rgba(255,248,230,.9)' : 'rgba(196,92,70,.6)'; ctx.lineWidth = 1.5; ctx.lineCap = 'butt'; ctx.beginPath();
    for (const [a, b, c, d] of [[X, Y, 1, 1], [X + 32, Y, -1, 1], [X, Y + 32, 1, -1], [X + 32, Y + 32, -1, -1]]) { ctx.moveTo(a + c * q, b); ctx.lineTo(a, b); ctx.lineTo(a, b + d * q); } ctx.stroke();
    const it = ITEMS[selected]; if (ok && it && !['fist', 'wrench', 'wear'].includes(it.type) && !tileAt(hover.x, hover.y) && !(world.trees[hover.y * W + hover.x])) { ctx.globalAlpha = .45; if (it.type === 'seed') drawIcon(ctx, selected, X + 8, Y + 14, 16); else drawIcon(ctx, selected, X, Y, 32); ctx.globalAlpha = 1; }
  }
  drawGuideMark(now);
  for (const d of Object.values(world.drops)) if (d.item !== 'gem' && d.n > 1) label(d.n, d.x + 9, d.y + 11, 8.5, '#f4ead6');
  const over = isTouch() ? null : wrenchHit(worldMouse(), false)?.name; wrenchAt.clear(); cv.style.cursor = over ? 'pointer' : '';
  const all = [...Object.values(others), ...(me.dead ? [] : [{ ...me, name: myName, worn, level, mine: true }])];
  for (const p of all) {
    if (p.ghost && now - p.ghost < 1200) continue; const y = p.y - (p.worn?.hat ? 22 : 8), own = world.owner === p.name, col = p.mine ? '#f3dca0' : '#f4efe6';
    const tag = clamp(13 / (10.5 * ZOOM), 1, 2), cx = p.x + 10; ctx.save(); ctx.translate(cx, y); ctx.scale(tag, tag); ctx.translate(-cx, -y);   // names stay readable on phones and when zoomed out
    label(p.name, p.x + 10, y, 10.5, own ? '#9fd6b8' : col); ctx.font = "700 10.5px 'Alegreya Sans'"; const wd = ctx.measureText(p.name).width; label(p.level || 1, p.x + 10 + wd / 2 + 4, y, 7.5, '#c9bda6', 'left');
    if (selected === WRENCH) {
      const lw = (ctx.font = "700 7.5px 'Alegreya Sans'", ctx.measureText(String(p.level || 1)).width), wx = p.x + 10 + wd / 2 + 4 + lw + 11, wy = y - 3.6, big = over === p.name ? 1.18 : 1; wrenchAt.set(p.name, [cx + (wx - cx) * tag, y + (wy - y) * tag]);
      ctx.fillStyle = big > 1 ? '#e3b95c' : 'rgba(36,27,21,.9)'; ctx.strokeStyle = big > 1 ? '#fff3cf' : '#b08d5b'; ctx.lineWidth = 1; ctx.beginPath(); ctx.arc(wx, wy, 7.4 * big, 0, 7); ctx.fill(); ctx.stroke(); drawIcon(ctx, WRENCH, wx - 5.6 * big, wy - 5.6 * big, 11.2 * big);
    }
    if (own) ctx.drawImage(objImg(SLOCK), 0, 64, 128, 128, p.x + 10 - wd / 2 - 11, y - 8.6, 10, 10);
    if (p.mine && me.hp < 100) { ctx.fillStyle = 'rgba(16,10,8,.8)'; ctx.fillRect(p.x - 5, y + 3, 30, 4); ctx.fillStyle = me.hp > 40 ? '#8fae4a' : '#c4543a'; ctx.fillRect(p.x - 4, y + 4, 28 * me.hp / 100, 2); }
    speech(p, now, y); ctx.restore();
  }
  for (const f of floaters) { ctx.globalAlpha = Math.max(0, 1 - Math.pow(f.age / 1.5, 3)); label(f.text, f.x, f.y - 26 * (1 - Math.pow(1 - Math.min(1, f.age / 1.2), 2)), 10.5, f.col); } ctx.globalAlpha = 1;
}
function speech(p, now, y) {
  if (!p.bubble || now - p.bubble.t > 5500) return; ctx.font = "500 10.5px 'Alegreya Sans'"; const words = p.bubble.text.split(' '), lines = ['']; for (const q of words) { const t = lines[lines.length - 1] + (lines[lines.length - 1] ? ' ' : '') + q; if (ctx.measureText(t).width > 150 && lines[lines.length - 1]) lines.push(q); else lines[lines.length - 1] = t; }
  const w = Math.max(...lines.map((l) => ctx.measureText(l).width)) + 14, h = lines.length * 12 + 8, x = p.x + 10 - w / 2, top = y - 18 - h; ctx.globalAlpha = Math.min(1, (5500 - (now - p.bubble.t)) / 500);
  ctx.fillStyle = 'rgba(244,236,218,.96)'; ctx.beginPath(); ctx.roundRect(x, top, w, h, 4); ctx.moveTo(p.x + 5, top + h); ctx.lineTo(p.x + 10, top + h + 6); ctx.lineTo(p.x + 14, top + h); ctx.fill(); ctx.fillStyle = '#2a2019'; ctx.textAlign = 'center'; lines.forEach((l, i) => ctx.fillText(l, p.x + 10, top + 14 + i * 12)); ctx.globalAlpha = 1;
}
function drawGhost(p, x, y, t, now) { const k = Math.min(1, t / 1100); ctx.save(); ctx.globalAlpha = (1 - k) * .8; ctx.filter = 'grayscale(1) brightness(1.5)'; ctx.translate(x + 10, y + 30); ctx.rotate(k * .5); ctx.translate(-x - 10, -y - 30); drawAvatar(ctx, { ...p, x: x + Math.sin(k * 9) * 3, y: y - k * 34, vx: 0, g: false, punchT: 0 }, now); ctx.restore(); }

// Block textures are made by background workers. Without them (an old browser) each is made here when first needed.
const texturesIn = new Promise((done) => {
  const ids = [6, 1, 2, 20, 21, 10, 4, 3, 18, 9, 13, 12, 16, 22, 23, 28, 29, 17].filter((id) => CONNECT.has(id)); let left = ids.length; const crew = [], finish = () => { crew.forEach((w) => w.terminate()); done(); };
  try {
    const n = Math.min(3, Math.max(1, (navigator.hardwareConcurrency || 2) - 1), ids.length);
    for (let k = 0; k < n; k++) {
      const w = new Worker('textures.js'); crew.push(w); w.onerror = finish;
      w.onmessage = ({ data: { id, px } }) => {
        const c = soft(TX); c.getContext('2d').putImageData(new ImageData(new Uint8ClampedArray(px), TX, TX), 0, 0);
        if (id === 3) lavaTex ||= c; else matCache[id] ||= c; if (!--left) finish();
      };
      w.postMessage(ids.filter((_, i) => i % n === k));
    }
  } catch { finish(); }
  setTimeout(finish, 12000);
});
// The small things are drawn while the menus are up, one at a time, so none has to be made in the middle of play.
texturesIn.then(() => {
  const jobs = [tileShadow, () => turf(0), () => matImg(19)]; for (const id in OBJ) jobs.push(() => objImg(+id));
  const next = () => { const j = jobs.shift(); if (!j) return; j(); (window.requestIdleCallback || setTimeout)(next, window.requestIdleCallback ? { timeout: 400 } : 30); }; setTimeout(next, 300);
});
