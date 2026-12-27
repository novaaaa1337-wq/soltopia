// Grow art. Every texture and sprite is generated here at load time: materials are height fields that get
// lit from the upper left, so stone, soil, timber and metal all sit in the same light.
const { ITEMS, SLOCK, DSLOCK, W, H, TS, WRENCH } = SG;

function rng(seed) { let s = (seed >>> 0) || 1; return () => { s ^= s << 13; s ^= s >>> 17; s ^= s << 5; return (s >>> 0) / 4294967296; }; }
const hash01 = (x, y, k = 0) => { let h = Math.imul(x + 1, 73856093) ^ Math.imul(y + 1, 19349663) ^ Math.imul(k + 1, 83492791); h = Math.imul(h ^ (h >>> 13), 1274126177); return ((h ^ (h >>> 16)) >>> 0) / 4294967296; };
const strHash = (s) => { let h = 7; for (const ch of String(s || '')) h = (Math.imul(h, 31) + ch.charCodeAt(0)) >>> 0; return h; };
const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const smooth = (a, b, v) => { const t = clamp((v - a) / (b - a)); return t * t * (3 - 2 * t); };
const canvas = (w, h = w) => { const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
const soft = (w, h = w) => { const c = canvas(w, h); c.getContext('2d', { willReadFrequently: true }); return c; };   // kept in memory: terrain is composed there, and copying back from the graphics card is slow
const hexRGB = (h) => { const n = parseInt(h.slice(1), 16); return [n >> 16, (n >> 8) & 255, n & 255]; };
const mix = (a, b, t) => { const p = hexRGB(a), q = hexRGB(b); return '#' + p.map((v, i) => Math.round(v + (q[i] - v) * t).toString(16).padStart(2, '0')).join(''); };
const shade = (hex, amt) => mix(hex, amt < 0 ? '#120d14' : '#fff6e0', Math.abs(amt));
function rr(c, x, y, w, h, r) { c.beginPath(); c.roundRect(x, y, w, h, r); }

// ======================= NOISE (tileable) =======================
function noise(seed, px, py = px) {
  const r = rng(seed * 7919 + 13), g = Float32Array.from({ length: px * py }, r);
  return (u, v) => {
    const x = u * px, y = v * py, xi = Math.floor(x), yi = Math.floor(y), fx = x - xi, fy = y - yi;
    const a = ((xi % px) + px) % px, b = (a + 1) % px, c = (((yi % py) + py) % py) * px, d = (((yi + 1) % py + py) % py) * px;
    const sx = fx * fx * (3 - 2 * fx), sy = fy * fy * (3 - 2 * fy);
    const t = g[c + a] + (g[c + b] - g[c + a]) * sx, q = g[d + a] + (g[d + b] - g[d + a]) * sx;
    return t + (q - t) * sy;
  };
}
function fbm(seed, p, oct = 4, py = p) {
  const n = Array.from({ length: oct }, (_, i) => noise(seed + i * 31, p << i, py << i));
  return (u, v) => { let s = 0, a = .5, t = 0; for (const f of n) { s += f(u, v) * a; t += a; a *= .5; } return s / t; };
}
function cells(seed, n) {                 // Worley cells: distance to nearest, distance to the seam, cell hash
  const r = rng(seed * 104729 + 7), pts = Array.from({ length: n * n }, () => [r(), r(), r()]), o = { f1: 0, seam: 0, id: 0, dx: 0, dy: 0 };
  return (u, v) => {
    const x = u * n, y = v * n, xi = Math.floor(x), yi = Math.floor(y); let f1 = 9, f2 = 9;
    for (let j = -1; j <= 1; j++) for (let i = -1; i <= 1; i++) {
      const p = pts[(((yi + j) % n + n) % n) * n + ((xi + i) % n + n) % n], dx = xi + i + p[0] - x, dy = yi + j + p[1] - y, d = Math.hypot(dx, dy);
      if (d < f1) { f2 = f1; f1 = d; o.id = p[2]; o.dx = dx; o.dy = dy; } else if (d < f2) f2 = d;
    }
    o.f1 = f1; o.seam = f2 - f1; return o;
  };
}
const ramp = (stops) => { const c = stops.map(hexRGB), n = c.length - 1; return (t, out) => { t = clamp(t) * n; const i = Math.min(n - 1, Math.floor(t)), f = t - i; for (let k = 0; k < 3; k++) out[k] = c[i][k] + (c[i + 1][k] - c[i][k]) * f; }; };

// ======================= MATERIALS =======================
const TX = 256;                           // one texture spans 4x4 tiles at 64px each
function material(fn, bump = 2.2, gloss = 0) {
  const hgt = new Float32Array(TX * TX), col = new Float32Array(TX * TX * 3), out = [0, 0, 0];
  for (let y = 0; y < TX; y++) for (let x = 0; x < TX; x++) { const i = y * TX + x; hgt[i] = fn(x / TX, y / TX, x, y, out); col[i * 3] = out[0]; col[i * 3 + 1] = out[1]; col[i * 3 + 2] = out[2]; }
  const c = soft(TX), g = c.getContext('2d'), im = g.createImageData(TX, TX), m = TX - 1;
  for (let y = 0; y < TX; y++) for (let x = 0; x < TX; x++) {
    const i = y * TX + x;
    const nx = (hgt[y * TX + ((x - 1) & m)] - hgt[y * TX + ((x + 1) & m)]) * bump, ny = (hgt[((y - 1) & m) * TX + x] - hgt[((y + 1) & m) * TX + x]) * bump;
    const l = 1 / Math.hypot(nx, ny, 1), d = (-nx * .5 - ny * .72 + .62) * l, lit = .5 + clamp(d, 0, 1.2) * .8, sp = gloss ? Math.pow(clamp(d * .95), 14) * gloss * 255 : 0;
    for (let k = 0; k < 3; k++) im.data[i * 4 + k] = col[i * 3 + k] * lit + sp;
    im.data[i * 4 + 3] = 255;
  }
  g.putImageData(im, 0, 0); return c;
}
const MATS = {
  1() {
    const n = fbm(11, 5, 5), fine = fbm(12, 40, 2), peb = cells(13, 15), r = ramp(['#3a291b', '#573f29', '#745638', '#8c6d49']);
    return material((u, v, x, y, o) => {
      const a = n(u, v), f = fine(u, v), p = peb(u, v); r(a * .9 + f * .35 - .12, o);
      let h = a * .9 + f * .5;
      if (p.id < .16 && p.f1 < .34) { const t = 1 - p.f1 / .34, g = 105 + p.id * 260; o[0] = g; o[1] = g * .92; o[2] = g * .82; h += .3 + Math.sqrt(t) * .55; }
      return h;
    }, 2.1);
  },
  2() {
    const n = fbm(21, 5, 5), c = cells(22, 7), w = fbm(24, 9, 2), r = ramp(['#31353b', '#4d535b', '#6b727a', '#8b9196', '#a5a8a8']);
    return material((u, v, x, y, o) => {
      const p = c(u + (w(u, v) - .5) * .06, v + (w(v, u) - .5) * .06), a = n(u, v), dome = smooth(0, .34, p.seam);
      r(.12 + p.id * .3 + a * .5 + dome * .12 - (1 - dome) * .3, o); return dome * 1.1 + a * 1.1;
    }, 2);
  },
  4() {
    const c = cells(41, 6), n = fbm(42, 10, 4), r = ramp(['#0e0d11', '#1f1d25', '#322f3a', '#45414f']);
    return material((u, v, x, y, o) => { const p = c(u, v), a = n(u, v); r(p.id * .45 + a * .35 + smooth(0, .2, p.seam) * .2, o); return (p.dx * (p.id - .5) + p.dy * (.5 - ((p.id * 7) % 1))) * 2 + smooth(0, .12, p.seam) + a * .5; }, 2.4, .12);
  },
  6() { return timber(['#5f3b1e', '#8c5b2f', '#b07b45', '#c99659'], false, 61); },
  9() { return brickwork(['#7d2f22', '#9a4230', '#b5573f'], '#a89a86', 91); },
  10() {
    const n = fbm(101, 4, 4), fine = noise(102, 128), r = ramp(['#a98352', '#cba76d', '#e2c48c', '#f0dbab']);
    return material((u, v, x, y, o) => { const a = n(u, v), rip = Math.sin((v * 11 + a * 2.2) * Math.PI * 2) * .5 + .5, f = fine(u, v); r(.25 + a * .4 + rip * .22 + (f - .5) * .35, o); return rip * .6 + f * .22 + a * .5; }, 1.5);
  },
  12() {
    const c = cells(121, 9), n = fbm(122, 6, 3), r = ramp(['#0c3f55', '#17708c', '#3aa9c2', '#8fe3ec', '#e4fdff']);
    return material((u, v, x, y, o) => { const p = c(u, v), k = (p.id * 13) % 1; r(.12 + p.id * .55 + (-p.dx - p.dy) * .35 + n(u, v) * .16 + (1 - smooth(0, .05, p.seam)) * .4, o); return (p.dx * (p.id - .5) + p.dy * (k - .5)) * 4.5; }, 2.4, .55);
  },
  13() {
    const n = fbm(131, 7, 4), c = cells(132, 11), r = ramp(['#70470f', '#a87318', '#d9a22e', '#f3ca5c', '#ffe9a6']);
    return material((u, v, x, y, o) => { const p = c(u, v), a = n(u, v); r(.25 + a * .55 + p.f1 * .2, o); return a * 1.3 - Math.pow(clamp(1 - p.f1 * 1.3), 2) * .9 + (x % 64 < 2 || y % 64 < 2 ? -.6 : 0); }, 2.3, .6);
  },
  16() {
    const c = cells(161, 7), n = fbm(162, 9, 3), r = ramp(['#08070b', '#15111d', '#251e33', '#443a5c']);
    return material((u, v, x, y, o) => { const p = c(u, v), k = (p.id * 11) % 1; r(.1 + p.id * .4 + n(u, v) * .3, o); return (p.dx * (p.id - .5) + p.dy * (k - .5)) * 5.5 + Math.sin(p.f1 * 26) * .05; }, 2.6, .75);
  },
  17() {
    const n = fbm(171, 4, 4), c = cells(172, 4), w = fbm(173, 6, 3), r = ramp(['#5f9dc4', '#8cc3dd', '#b9e1ee', '#eefbff']);
    return material((u, v, x, y, o) => { const p = c(u + (w(u, v) - .5) * .2, v + (w(v, u) - .5) * .2), a = n(u, v), crack = 1 - smooth(0, .035, p.seam); r(.15 + a * .7 + crack * .7, o); return a * .7 - crack * .25; }, 1.6, .5);
  },
  18() {
    const n = fbm(181, 3, 5), n2 = fbm(182, 7, 4), r = ramp(['#8b867e', '#c3bdb3', '#e0dbd1', '#f1eee6']);
    return material((u, v, x, y, o) => { const vein = 1 - smooth(0, .055, Math.abs(n(u, v) - .5)), vein2 = 1 - smooth(0, .025, Math.abs(n2(u, v) - .47)), seam = x % 64 < 2 || (y % 64 < 2); r(.82 + n2(u, v) * .2 - vein * .5 - vein2 * .22 - (seam ? .6 : 0), o); return seam ? -.5 : 0; }, 2, .16);
  },
  19() {
    const base = MATS[2](), g = base.getContext('2d'), n = fbm(191, 6, 4), leaf = cells(192, 34), r = ramp(['#2b3b1a', '#46602a', '#66833a', '#8ea552']);
    const moss = material((u, v, x, y, o) => { const p = leaf(u, v); r(n(v, u) * .5 + p.id * .35 + (1 - p.f1) * .15, o); return (1 - p.f1) * 1.1; }, 1.6), mg = moss.getContext('2d'), im = mg.getImageData(0, 0, TX, TX);
    for (let y = 0; y < TX; y++) for (let x = 0; x < TX; x++) im.data[(y * TX + x) * 4 + 3] = smooth(.47, .56, n(x / TX, y / TX)) * 255;
    mg.putImageData(im, 0, 0); g.shadowColor = 'rgba(0,0,0,.5)'; g.shadowBlur = 5; g.shadowOffsetY = 2; g.drawImage(moss, 0, 0); return base;
  },
  20() {
    const n = fbm(201, 4, 5), c = cells(202, 5), w = fbm(203, 7, 3), r = ramp(['#120e0c', '#221a16', '#332822', '#443730']);
    return material((u, v, x, y, o) => { const p = c(u + (w(u, v) - .5) * .12, v + (w(v, u) - .5) * .12), a = n(u, v), d = smooth(0, .4, p.seam); r(a * .65 + p.id * .16 + d * .1, o); return d * .9 + a * 1.2; }, 1.7);
  },
  21() { return timber(['#2a1a10', '#3f2918', '#553921', '#654730'], true, 211); },
  22() { return brickwork(['#3a1d17', '#4a2820', '#59342a'], '#453a32', 221); },
  23() {
    const n = fbm(231, 3, 5), r = ramp(['#45413e', '#67625e', '#7e7974', '#928d87']);
    return material((u, v, x, y, o) => { const vein = 1 - smooth(0, .06, Math.abs(n(u, v) - .5)), seam = x % 64 < 3 || y % 64 < 3; r(.7 - vein * .4 + n(v, u) * .25 - (seam ? .6 : 0), o); return seam ? -.6 : 0; }, 1.8);
  },
  28() {
    const n = fbm(281, 4, 4), f = noise(282, 96), r = ramp(['#a9bfd4', '#cddbe8', '#eaf1f6', '#ffffff']);
    return material((u, v, x, y, o) => { const a = n(u, v), k = f(u, v); r(.3 + a * .75 + (k > .93 ? .4 : 0), o); return a * 1.7 + k * .1; }, 1.7);
  },
  29() {
    const n = fbm(291, 5, 3), a = cells(292, 21), b = cells(293, 15), r = ramp(['#162410', '#28411a', '#416428', '#628a39', '#8db055']);
    return material((u, v, x, y, o) => { const p = a(u, v), q1 = p.f1, id1 = p.id, q = b(u, v), top = 1 - q.f1; r(top * .42 + q.id * .25 + n(u, v) * .3 + (1 - q1) * .18 + id1 * .1 - .12, o); return top * 1.8 + (1 - q1) * .7; }, 1.9);
  },
};
function timber(cols, vertical, seed) {
  const g1 = noise(seed, 3, 48), g2 = noise(seed + 1, 9, 128), wav = noise(seed + 2, 4, 6), r = ramp(cols), P = 32, L = 128;
  return material((u, v, x, y, o) => {
    if (vertical) { [u, v] = [v, u]; [x, y] = [y, x]; }
    const row = Math.floor(y / P), xo = (x + row * 53) % TX, pl = Math.floor(xo / L), tone = hash01(row, pl, seed), wy = v + (wav(u, v) - .5) * .02;
    const e = Math.min(y % P, P - 1 - (y % P)), j = Math.min(xo % L, L - 1 - (xo % L));
    const kx = (xo % L) - 30 - tone * 60, ky = (y % P) - 16, knot = Math.exp(-(kx * kx * .012 + ky * ky * .05)) * (tone > .55 ? 1 : 0), grain = g1(u + tone * 3, wy + knot * .05) * .6 + g2(u + tone, wy) * .4;
    r(.2 + tone * .32 + grain * .55 - knot * .5 - (e < 1.5 || j < 1.5 ? .7 : 0), o);
    const nail = (j > 5 && j < 9 && Math.abs(ky) > 7 && Math.abs(ky) < 11); if (nail) { o[0] = 58; o[1] = 54; o[2] = 52; }
    return grain * .55 + smooth(0, 4, e) * .9 + smooth(0, 4, j) * .5 + (nail ? .3 : 0);
  }, 1.9);
}
function brickwork(cols, mortar, seed) {
  const n = fbm(seed, 14, 3), big = fbm(seed + 1, 4, 3), r = ramp(cols), m = hexRGB(mortar), P = 16, L = 32;
  return material((u, v, x, y, o) => {
    const row = Math.floor(y / P), xo = (x + (row % 2) * 16) % TX, b = Math.floor(xo / L), t = hash01(row, b, seed), a = n(u, v), wob = (a - .5) * 2.4;
    const e = Math.min(y % P, P - (y % P), xo % L, L - (xo % L)) + wob;
    if (e < 1.7) { const k = .72 + a * .4; o[0] = m[0] * k; o[1] = m[1] * k; o[2] = m[2] * k; return a * .25; }
    r(t * .75 + a * .4 + big(u, v) * .2 - .15, o); return 1 + smooth(1.7, 4, e) * .6 + a * .5;
  }, 1.8);
}
const matCache = {};
const matImg = (id) => (id === 5 ? matImg(1) : (matCache[id] ||= (MATS[id] || MATS[1])()));
let lavaTex = null;
function lavaImg() {
  if (lavaTex) return lavaTex;
  const c = cells(31, 7), n = fbm(32, 6, 4), r = ramp(['#1c0906', '#4d1307', '#b8340a', '#f0761a', '#ffc04a', '#fff3b8']), o = [0, 0, 0];
  const cv = soft(TX), g = cv.getContext('2d'), im = g.createImageData(TX, TX);
  for (let y = 0; y < TX; y++) for (let x = 0; x < TX; x++) { const u = x / TX, v = y / TX, a = n(u, v), p = c(u + a * .1, v + a * .1), k = (y * TX + x) * 4; r(clamp(1 - smooth(0, .42, p.seam) * .85 + (a - .5) * .7), o); im.data.set([o[0], o[1], o[2], 255], k); }
  g.putImageData(im, 0, 0); return (lavaTex = cv);
}

// ======================= TILE EDGES =======================
// Side states: 0 same material, 1 open air, 2 a softer solid that this one spills over, 3 a solid that spills over this one, 4 hard seam
const ROUGH = new Set([1, 2, 5, 10, 19, 20, 28, 29]);
const CONNECT = new Set([1, 2, 3, 4, 5, 6, 7, 9, 10, 12, 13, 16, 17, 18, 19, 20, 21, 22, 23, 28, 29]);
const PRIO = { 4: 0, 1: 1, 5: 1, 10: 2, 28: 3, 2: 4, 19: 5, 29: 6 };
const PADT = 16, TP = 64 + PADT * 2;
const edgeNoise = Array.from({ length: 16 }, (_, k) => {
  const r = rng(k * 977 + 5), a = Array.from({ length: 9 }, r), b = Array.from({ length: 33 }, r); a[0] = a[8] = .5; b[0] = b[32] = .5;
  const at = (arr, t) => { const i = Math.min(arr.length - 2, Math.floor(t)), f = t - i; return arr[i] + (arr[i + 1] - arr[i]) * f * f * (3 - 2 * f); };
  return Float32Array.from({ length: 65 }, (_, i) => at(a, i / 8) * .72 + at(b, i / 2) * .28);
});
const maskCache = new Map();
function edgeMask(sides, diag, v, rough) {
  const key = sides.join('') + diag + '|' + v + rough;
  if (maskCache.has(key)) return maskCache.get(key);
  const mask = canvas(TP), rim = canvas(TP), mg = mask.getContext('2d', { willReadFrequently: true }), rg = rim.getContext('2d', { willReadFrequently: true }), mi = mg.createImageData(TP, TP), ri = rg.createImageData(TP, TP);
  const [sT, sR, sB, sL] = sides, e = [0, 0, 0, 0], NO = edgeNoise;
  const off = (st, nz) => (st === 1 ? (rough ? .8 + nz * 6.5 : .6) : st === 2 ? -(1 + nz * 9) : 0);
  for (let py = 0; py < TP; py++) for (let px = 0; px < TP; px++) {
    const x = px - PADT + .5, y = py - PADT + .5, cx = clamp(Math.floor(x), 0, 64), cy = clamp(Math.floor(y), 0, 64), i = (py * TP + px) * 4;
    e[0] = off(sT, NO[v][cx]); e[1] = off(sR, NO[v + 4][cy]); e[2] = off(sB, NO[v + 8][cx]); e[3] = off(sL, NO[v + 12][cy]);
    const dT = y - e[0], dR = 64 - e[1] - x, dB = 64 - e[2] - y, dL = x - e[3];
    if ((!sT && y < 0) || (!sB && y > 64) || (!sL && x < 0) || (!sR && x > 64)) continue;
    let d = 99, side = 0;
    const soft = (s) => s === 1 || s === 2, tr = (s, dd, k) => { if (s && s !== 4 && s !== 3) { if (dd < d) { d = dd; side = k; } } else if (dd < 0) d = -9; };
    tr(sT, dT, 0); tr(sB, dB, 2); tr(sL, dL, 3); tr(sR, dR, 1);
    const R = rough ? 15 : 4, corner = (a, b, da, db) => { if (soft(a) && soft(b) && da < R && db < R) d = Math.min(d, R - Math.hypot(R - da, R - db)); };
    corner(sT, sL, dT, dL); corner(sT, sR, dT, dR); corner(sB, sL, dB, dL); corner(sB, sR, dB, dR);
    let cc = 99;                               // inner corners keep the contour unbroken
    if (diag & 1) cc = Math.min(cc, Math.hypot(x, y)); if (diag & 2) cc = Math.min(cc, Math.hypot(64 - x, y));
    if (diag & 4) cc = Math.min(cc, Math.hypot(64 - x, 64 - y)); if (diag & 8) cc = Math.min(cc, Math.hypot(x, 64 - y));
    const alpha = clamp(Math.min(d, cc - (rough ? 2.4 : 0)) + .5);
    if (alpha <= 0) continue;
    mi.data[i + 3] = alpha * 255;
    let dark = 0, light = 0; const dd = Math.min(d, cc);
    if (dd < 3.2) dark = .62 * (1 - dd / 3.2);
    if (sT === 1) light += .34 * Math.pow(clamp(1 - dT / 13), 1.6); if (sL === 1) light += .15 * Math.pow(clamp(1 - dL / 11), 1.6);
    if (sB === 1) dark = Math.max(dark, .5 * Math.pow(clamp(1 - dB / 20), 1.4)); if (sR === 1) dark = Math.max(dark, .3 * Math.pow(clamp(1 - dR / 14), 1.4));
    for (const [s, q] of [[sT, dT], [sR, dR], [sB, dB], [sL, dL]]) { if (s === 3) dark = Math.max(dark, .42 * clamp(1 - q / 13)); if (s === 4) dark = Math.max(dark, .55 * clamp(1 - q / 3)); }
    if (dark > light) { ri.data[i] = 14; ri.data[i + 1] = 9; ri.data[i + 2] = 14; ri.data[i + 3] = dark * 255 * alpha; }
    else { ri.data[i] = 255; ri.data[i + 1] = 244; ri.data[i + 2] = 214; ri.data[i + 3] = (light - dark) * 255 * alpha; }
  }
  mg.putImageData(mi, 0, 0); rg.putImageData(ri, 0, 0);
  const out = { mask, rim }; maskCache.set(key, out); return out;
}
const tmpT = canvas(TP), tmpG = tmpT.getContext('2d', { willReadFrequently: true });
// Draws one block into a 64px-per-tile context whose origin is the world origin.
function stampTile(g, id, tx, ty, sides, diag) {
  const X = tx * 64, Y = ty * 64;
  if (id === 7) return stampGlass(g, X, Y, sides);
  const tex = id === 3 ? lavaImg() : matImg(id);
  if (!diag && !(sides[0] | sides[1] | sides[2] | sides[3])) { g.drawImage(tex, (tx & 3) * 64, (ty & 3) * 64, 64, 64, X, Y, 64, 64); return; }
  const { mask, rim } = edgeMask(sides, diag, Math.floor(hash01(tx, ty) * 4), ROUGH.has(id) ? 1 : 0);
  tmpG.globalCompositeOperation = 'copy'; tmpG.drawImage(mask, 0, 0);
  tmpG.globalCompositeOperation = 'source-in'; tmpG.save(); tmpG.translate(PADT - (tx & 3) * 64, PADT - (ty & 3) * 64);
  tmpG.fillStyle = tex._pat ||= tmpG.createPattern(tex, 'repeat'); tmpG.fillRect((tx & 3) * 64 - PADT, (ty & 3) * 64 - PADT, TP, TP); tmpG.restore();
  tmpG.globalCompositeOperation = 'source-over'; tmpG.drawImage(rim, 0, 0);
  g.drawImage(tmpT, X - PADT, Y - PADT);
}
function stampGlass(g, X, Y, s) {
  const f = g.createLinearGradient(X, Y, X + 64, Y + 64); f.addColorStop(0, 'rgba(214,238,240,.34)'); f.addColorStop(.5, 'rgba(150,196,206,.18)'); f.addColorStop(1, 'rgba(180,220,224,.28)');
  g.fillStyle = f; g.fillRect(X, Y, 64, 64);
  g.fillStyle = 'rgba(255,255,255,.3)'; g.beginPath(); g.moveTo(X + 10, Y + 40); g.lineTo(X + 40, Y + 10); g.lineTo(X + 50, Y + 10); g.lineTo(X + 10, Y + 50); g.fill();
  g.fillStyle = 'rgba(255,255,255,.18)'; g.beginPath(); g.moveTo(X + 22, Y + 54); g.lineTo(X + 54, Y + 22); g.lineTo(X + 54, Y + 27); g.lineTo(X + 27, Y + 54); g.fill();
  const bar = (x, y, w, h) => { g.fillStyle = '#5c4630'; g.fillRect(x, y, w, h); g.fillStyle = 'rgba(255,225,170,.3)'; g.fillRect(x, y, w > h ? w : 2, w > h ? 2 : h); };
  if (s[0]) bar(X, Y, 64, 6); if (s[2]) bar(X, Y + 58, 64, 6); if (s[3]) bar(X, Y, 6, 64); if (s[1]) bar(X + 58, Y, 6, 64);
}
let turfImgs = null;
function turf(v) {                            // grass cap: 64 wide, blades rise 14px above the block and hang over the soil
  if (!turfImgs) turfImgs = Array.from({ length: 4 }, (_, k) => {
    const c = soft(64, 48), g = c.getContext('2d'), r = rng(k * 71 + 3), nz = edgeNoise[k + 2];
    for (let pass = 0; pass < 3; pass++) for (let i = 0; i < 90; i++) {
      const x = r() * 64, down = pass === 0, len = down ? 7 + nz[Math.floor(x)] * 14 * r() : 5 + r() * (pass === 2 ? 8 : 11), y0 = down ? 15 : 17 + r() * 5, lean = (r() - .5) * 6;
      g.strokeStyle = [['#27401b', '#31501f'], ['#456d28', '#527d2e'], ['#76a23c', '#9abf52']][pass][r() < .5 ? 0 : 1]; g.lineWidth = 1.4 + r() * 1.2; g.lineCap = 'round';
      for (const ox of [-64, 0, 64]) { g.beginPath(); g.moveTo(x + ox, y0); g.quadraticCurveTo(x + ox + lean * .3, y0 + (down ? len * .6 : -len * .6), x + ox + lean, y0 + (down ? len : -len)); g.stroke(); }
    }
    return c;
  });
  return turfImgs[v & 3];
}

// ======================= PAINT HELPERS =======================
// Fill a path with light from the upper left and a contour in a darker shade of its own colour.
function vol(c, col, box, line = 1.1, amt = .22) {
  const g = c.createLinearGradient(box[0], box[1], box[2], box[3]); g.addColorStop(0, shade(col, amt)); g.addColorStop(.45, col); g.addColorStop(1, shade(col, -amt * 1.5));
  c.fillStyle = g; c.fill(); if (line) { c.lineWidth = line; c.strokeStyle = shade(col, -.68); c.lineJoin = 'round'; c.stroke(); }
}
function poly(c, pts, close = true) { c.beginPath(); pts.forEach(([x, y], i) => (i ? c.lineTo(x, y) : c.moveTo(x, y))); if (close) c.closePath(); }
function grain(c, x, y, w, h, id, a = .5) { c.save(); c.globalAlpha = a; c.clip(); c.drawImage(matImg(id), 0, 0, 128, 128, x, y, w, h); c.restore(); }

// ======================= OBJECT SPRITES (32-unit box) =======================
const OBJ = {
  8(c) {                                       // stone arch with an oak door
    c.save(); rr(c, 1, -7, 30, 39, [15, 15, 1, 1]); c.save(); grain(c, -4, -10, 44, 44, 2, 1); c.restore(); rr(c, 1, -7, 30, 39, [15, 15, 1, 1]); c.lineWidth = 1.4; c.strokeStyle = '#1c1d22'; c.stroke();
    rr(c, 5, -3, 22, 35, [11, 11, 0, 0]); c.fillStyle = '#1a0f09'; c.fill(); c.save(); rr(c, 6, -2, 20, 34, [10, 10, 0, 0]); grain(c, 0, -8, 34, 44, 21, 1); c.restore();
    rr(c, 6, -2, 20, 34, [10, 10, 0, 0]); c.fillStyle = 'rgba(176,104,48,.42)'; c.fill();
    c.fillStyle = '#26221f'; for (const y of [6, 23]) { rr(c, 6, y, 15, 2.6, 1); c.fill(); } c.fillStyle = 'rgba(255,255,255,.2)'; c.fillRect(6, 6, 14, .7); c.fillRect(6, 23, 14, .7);
    c.beginPath(); c.arc(22.5, 16, 1.7, 0, 7); vol(c, '#c9963a', [21, 14, 24, 18], .7);
    const g = c.createRadialGradient(16, 3, 0, 16, 3, 5); g.addColorStop(0, '#ffe7a8'); g.addColorStop(1, '#d98a2c'); rr(c, 13, 0, 6, 6, 3); c.fillStyle = g; c.fill(); c.strokeStyle = '#26221f'; c.lineWidth = 1; c.stroke(); c.beginPath(); c.moveTo(16, 0); c.lineTo(16, 6); c.stroke(); c.restore();
  },
  11(c) {
    const n = fbm(1101, 6, 4), k = 64, t = canvas(k), g = t.getContext('2d'), im = g.createImageData(k, k), puffs = [[15, 32, 13], [31, 23, 18], [48, 31, 14], [32, 38, 15]];
    for (let y = 0; y < k; y++) for (let x = 0; x < k; x++) { let d = -9; for (const [a, b, r] of puffs) d = Math.max(d, r - Math.hypot(x - a, (y - b) * 1.15)); const a = n(x / k, y / k); d += (a - .5) * 12; const s = 255 - clamp((y - 18) / 34) * 62 - (1 - a) * 16; im.data.set([s - 6, s, Math.min(255, s + 8), clamp(d / 5) * 245], (y * k + x) * 4); }
    g.putImageData(im, 0, 0); c.drawImage(t, 0, 0, 32, 32);
  },
  14(c) {
    for (const x of [4, 25]) { poly(c, [[x, 7], [x + 3, 7], [x + 3, 14], [x + 1.5, 17], [x, 14]]); vol(c, '#4a4543', [x, 7, x + 3, 17], .8); }
    c.save(); c.beginPath(); c.rect(0, 0, 32, 8); c.save(); grain(c, 0, 0, 32, 32, 6, 1); c.restore(); c.fillStyle = 'rgba(255,235,190,.3)'; c.fillRect(0, 0, 32, 1.2); c.fillStyle = 'rgba(20,8,4,.55)'; c.fillRect(0, 6.4, 32, 1.6); c.restore();
  },
  15(c) {
    rr(c, 0, 26, 32, 6, 1); vol(c, '#4b4a50', [0, 26, 0, 32], 1);
    for (const [x, h] of [[1, 20], [8.5, 25], [16.5, 23], [24, 19]]) {
      poly(c, [[x, 27], [x + 3.6, 27 - h], [x + 7.2, 27]]); c.fillStyle = '#8d929b'; c.fill(); poly(c, [[x, 27], [x + 3.6, 27 - h], [x + 3.2, 27]]); c.fillStyle = '#d3d7dc'; c.fill();
      poly(c, [[x, 27], [x + 3.6, 27 - h], [x + 7.2, 27]]); c.lineWidth = .9; c.strokeStyle = '#26262b'; c.stroke();
      poly(c, [[x + 2.2, 27 - h * .62], [x + 3.6, 27 - h], [x + 4.8, 27 - h * .68], [x + 3.7, 27 - h * .5]]); c.fillStyle = 'rgba(112,24,18,.75)'; c.fill();
    }
  },
  24(c) {
    poly(c, [[14.4, 13], [17.6, 13], [17, 31], [15, 31]]); c.save(); grain(c, 10, 8, 14, 26, 6, 1); c.restore(); poly(c, [[14.4, 13], [17.6, 13], [17, 31], [15, 31]]); c.lineWidth = .9; c.strokeStyle = '#2a170b'; c.stroke();
    rr(c, 13.2, 11, 5.6, 5.4, 1.4); vol(c, '#5d4a3a', [13, 11, 19, 16], .9); c.fillStyle = '#b9a07a'; c.fillRect(13.4, 13, 5.2, 1);
  },
  25(c) {
    c.strokeStyle = '#2b2624'; c.lineWidth = 1.6; c.beginPath(); c.arc(16, 6, 3.4, Math.PI, 0); c.stroke();
    poly(c, [[10, 11], [16, 5.5], [22, 11]]); vol(c, '#554a42', [10, 5, 22, 11], 1);
    const g = c.createRadialGradient(16, 19, 0, 16, 19, 9); g.addColorStop(0, '#fffbe0'); g.addColorStop(.5, '#ffcf69'); g.addColorStop(1, '#c9761f'); rr(c, 10.5, 11, 11, 15, 1); c.fillStyle = g; c.fill();
    c.strokeStyle = '#2b2624'; c.lineWidth = 1.4; c.stroke(); c.beginPath(); c.moveTo(16, 11); c.lineTo(16, 26); c.moveTo(10.5, 18.5); c.lineTo(21.5, 18.5); c.lineWidth = .9; c.stroke(); rr(c, 9, 26, 14, 4, 1); vol(c, '#554a42', [9, 26, 23, 30], 1);
  },
  26(c) {
    c.strokeStyle = '#3f6325'; c.lineWidth = 1.5; for (const [x, h, l] of [[11, 14, -2], [18, 19, 1], [23, 11, 2]]) {
      c.beginPath(); c.moveTo(x, 32); c.quadraticCurveTo(x - l, 32 - h * .5, x + l, 32 - h); c.stroke();
      c.beginPath(); c.ellipse(x - 2.4, 29, 3, 1.1, .5, 0, 7); c.fillStyle = '#4f7d2c'; c.fill();
      for (let k = 0; k < 5; k++) { const a = k * 1.257 + x; c.beginPath(); c.ellipse(x + l + Math.cos(a) * 2, 32 - h + Math.sin(a) * 1.7, 2.3, 1.9, a, 0, 7); c.fillStyle = k % 2 ? '#c23a28' : '#dd5438'; c.fill(); }
      c.beginPath(); c.arc(x + l, 32 - h, 1.2, 0, 7); c.fillStyle = '#231414'; c.fill();
    }
  },
  27(c) {
    for (const [x, h, r] of [[11, 10, 5], [20, 17, 7], [27, 7, 3.4]]) {
      c.beginPath(); c.moveTo(x - 1.3, 32); c.quadraticCurveTo(x, 32 - h * .5, x - .8, 32 - h); c.lineTo(x + .9, 32 - h); c.quadraticCurveTo(x + 1.6, 32 - h * .5, x + 1.5, 32); vol(c, '#bcd3cf', [x - 2, 0, x + 2, 0], .7);
      c.beginPath(); c.moveTo(x - r, 32 - h); c.quadraticCurveTo(x - r * .8, 32 - h - r * 1.1, x, 32 - h - r * 1.1); c.quadraticCurveTo(x + r * .8, 32 - h - r * 1.1, x + r, 32 - h); c.quadraticCurveTo(x, 32 - h + r * .35, x - r, 32 - h);
      vol(c, '#3f9fba', [x - r, 32 - h - r, x + r, 32 - h], .9, .34); c.fillStyle = '#d2fbff'; for (const [a, b] of [[-.4, -.5], [.25, -.65], [.5, -.25]]) { c.beginPath(); c.arc(x + a * r, 32 - h + b * r, r * .13, 0, 7); c.fill(); }
    }
  },
  [SLOCK](c) { padlock(c, '#6d4f9c', '#53b99a'); },
  [DSLOCK](c) { padlock(c, '#cfe6ea', '#5fb8d6', true); },
};
function padlock(c, body, trim, gem) {
  c.lineCap = 'round'; c.strokeStyle = '#24242a'; c.lineWidth = 6; c.beginPath(); c.moveTo(10, 16); c.lineTo(10, 11); c.arc(16, 11, 6, Math.PI, 0); c.lineTo(22, 16); c.stroke();
  const g = c.createLinearGradient(8, 0, 24, 0); g.addColorStop(0, '#f0f1ee'); g.addColorStop(.5, '#a6abad'); g.addColorStop(1, '#6a7074'); c.strokeStyle = g; c.lineWidth = 3.6; c.stroke(); c.lineCap = 'butt';
  rr(c, 5, 14, 22, 17, 3.5); vol(c, body, [5, 14, 27, 31], 1.3, .3); rr(c, 7, 16, 18, 13, 2); c.lineWidth = 1.3; c.strokeStyle = trim; c.stroke();
  c.fillStyle = 'rgba(255,255,255,.35)'; rr(c, 7, 15, 18, 2, 1); c.fill();
  for (const [x, y] of [[7.6, 16.6], [24.4, 16.6], [7.6, 28.4], [24.4, 28.4]]) { c.beginPath(); c.arc(x, y, .9, 0, 7); c.fillStyle = '#e7d9a8'; c.fill(); }
  if (gem) { c.save(); c.translate(16, 22.5); c.scale(.72, .72); gemPath(c, '#8fe3f2'); c.restore(); }
  else { c.beginPath(); c.arc(16, 21, 2.6, 0, 7); c.fillStyle = '#120c18'; c.fill(); poly(c, [[15, 22], [17, 22], [17.8, 27], [14.2, 27]]); c.fill(); }
}
const objCache = {};
function objImg(id) {                          // 128px canvas, 32 units wide, with 16 units of headroom
  if (objCache[id]) return objCache[id];
  const c = soft(128, 192), g = c.getContext('2d'); g.scale(4, 4); g.translate(0, 16); OBJ[id](g); return (objCache[id] = c);
}

// ======================= GEMS, SEEDS, TOOLS =======================
const GEMCOL = { 1: '#c8423f', 5: '#3f83c4', 10: '#9250b8' };
function gemPath(c, col) {
  const f = (pts, k) => { poly(c, pts); c.fillStyle = shade(col, k); c.fill(); };
  f([[-7, -2], [-4, -7], [0, -7], [-2.6, -2]], .5); f([[0, -7], [4, -7], [2.6, -2], [-2.6, -2]], .28); f([[4, -7], [7, -2], [2.6, -2]], .06);
  f([[-7, -2], [-2.6, -2], [0, 8]], .16); f([[-2.6, -2], [2.6, -2], [0, 8]], -.08); f([[2.6, -2], [7, -2], [0, 8]], -.38);
  poly(c, [[-7, -2], [-4, -7], [4, -7], [7, -2], [0, 8]]); c.lineWidth = 1; c.lineJoin = 'round'; c.strokeStyle = shade(col, -.72); c.stroke();
}
function drawGem(c, x, y, s, v, spin) { c.save(); c.translate(x, y); c.scale(Math.max(.2, Math.abs(spin)) * s / 16, s / 16); gemPath(c, GEMCOL[v] || GEMCOL[1]); c.restore(); }
function drawSeed(c, id, x, y, s) {
  const col = ITEMS[ITEMS[id].of].col, cap = leafCol(ITEMS[id].of);
  c.save(); c.translate(x + s / 2, y + s / 2 + s * .04); c.scale(s / 32, s / 32); c.rotate(.42);
  c.beginPath(); c.moveTo(0, -12); c.bezierCurveTo(9, -8, 10, 7, 0, 11); c.bezierCurveTo(-10, 7, -9, -8, 0, -12); vol(c, col, [-8, -10, 8, 11], 1.4, .34);
  c.save(); c.clip(); c.strokeStyle = shade(col, -.4); c.lineWidth = 1.1; for (const k of [-5, 0, 5]) { c.beginPath(); c.moveTo(0, -12); c.quadraticCurveTo(k * 1.7, 0, k * .4, 12); c.stroke(); }
  c.beginPath(); c.moveTo(-12, -14); c.lineTo(12, -14); c.lineTo(12, -4); c.quadraticCurveTo(6, -1, 3, -5); c.quadraticCurveTo(0, 0, -3, -4.6); c.quadraticCurveTo(-7, -1, -12, -5); vol(c, cap, [-8, -12, 8, -2], 1); c.restore();
  c.strokeStyle = '#4b3522'; c.lineWidth = 2; c.lineCap = 'round'; c.beginPath(); c.moveTo(0, -11.5); c.quadraticCurveTo(0, -14, 2.4, -15); c.stroke();
  c.fillStyle = 'rgba(255,255,255,.4)'; c.beginPath(); c.ellipse(-3.6, 1, 1.5, 4, .16, 0, 7); c.fill(); c.restore();
}
function drawFist(c, x, y, s) {
  const k = '#d49b72'; c.save(); c.translate(x + s / 2, y + s / 2); c.scale(s / 32, s / 32); c.rotate(-.12);
  rr(c, -8, 5, 15, 9, 2); vol(c, '#7b4f33', [-8, 5, 8, 14], 1.2);
  rr(c, -10, -9, 19, 17, 6); vol(c, k, [-9, -9, 9, 9], 1.3); c.strokeStyle = shade(k, -.5); c.lineWidth = 1.1; for (const q of [-5.4, -.6, 4.2]) { c.beginPath(); c.moveTo(q, -8.4); c.quadraticCurveTo(q + .8, -4, q, -.5); c.stroke(); }
  c.beginPath(); c.moveTo(-10, -1); c.bezierCurveTo(-13, 4, -7, 7, 0, 5.4); c.bezierCurveTo(4, 4.6, 4, .4, 0, .4); c.bezierCurveTo(-4, .4, -7, -2, -10, -1); vol(c, shade(k, .06), [-10, -1, 4, 7], 1.1); c.restore();
}
function drawWrench(c, x, y, s) {
  c.save(); c.translate(x + s / 2, y + s / 2); c.scale(s / 32, s / 32); c.rotate(-.76);
  c.beginPath(); c.moveTo(-2.4, -3); c.arc(0, -9, 6.6, 2, .5 * Math.PI + 3.4); c.lineTo(-2.6, -9.4); c.lineTo(0, -7); c.lineTo(2.6, -9.4); c.lineTo(3, -15); c.arc(0, -9, 6.6, -1.1, 1.14); c.lineTo(2.4, 13); c.quadraticCurveTo(0, 16, -2.4, 13); c.closePath(); vol(c, '#9aa1a6', [-7, -12, 7, 12], 1.3, .34);
  rr(c, -3, 3, 6, 11.5, 2.4); vol(c, '#7c3427', [-3, 3, 3, 14], 1.1); c.strokeStyle = 'rgba(0,0,0,.35)'; c.lineWidth = 1; for (const q of [6, 8.6, 11.2]) { c.beginPath(); c.moveTo(-2.6, q); c.lineTo(2.6, q - 1); c.stroke(); } c.restore();
}

function drawBag(c, x, y, s) {
  c.save(); c.translate(x + s / 2, y + s / 2); c.scale(s / 32, s / 32); c.strokeStyle = '#3a2417'; c.lineWidth = 2.4; c.beginPath(); c.arc(0, -9, 4, Math.PI, 0); c.stroke();
  for (const q of [-12.500, 8.500]) { rr(c, q, 0, 4, 9, 1.500); vol(c, '#6e472b', [q, 0, q + 4, 9], 1); } rr(c, -10, -10, 20, 23, [6, 6, 3, 3]); vol(c, '#8a5c38', [-10, -10, 10, 13], 1.300, .28); rr(c, -7, 2, 14, 9, 2); vol(c, '#7a4f2f', [-7, 2, 7, 11], 1);
  c.beginPath(); c.moveTo(-10, -6); c.quadraticCurveTo(-9, -10.500, -4, -10.500); c.lineTo(4, -10.500); c.quadraticCurveTo(9, -10.500, 10, -6); c.lineTo(10, -2); c.quadraticCurveTo(0, 2, -10, -2); c.closePath(); vol(c, '#9a6a42', [-10, -10, 10, 0], 1.200, .28);
  rr(c, -1.800, -3, 3.600, 6, .8); vol(c, '#c39a45', [-2, -3, 2, 3], .9); c.restore();
}

// ======================= WEARABLES =======================
const HATS = {
  200(c) { rr(c, -8, -55, 17, 16, [2.4, 2.4, 0, 0]); vol(c, '#2f2b30', [-8, -55, 9, -40], 1); c.fillStyle = '#7a2a26'; c.fillRect(-7.6, -44.5, 16.2, 3.4); c.beginPath(); c.ellipse(.6, -40, 13.5, 2.7, 0, 0, 7); vol(c, '#2f2b30', [-13, -43, 13, -37], 1); },
  201(c) {
    poly(c, [[-8, -38.5], [9, -38.5], [1.5, -59]]); vol(c, '#c9553f', [-8, -58, 9, -38], 1); c.save(); c.clip(); c.strokeStyle = '#e9cf8f'; c.lineWidth = 2.6; for (const y of [-41, -47, -53]) { c.beginPath(); c.moveTo(-10, y + 3); c.lineTo(11, y - 2); c.stroke(); } c.restore();
    for (let k = 0; k < 7; k++) { c.beginPath(); c.arc(1.5 + Math.cos(k) * 1.8, -59 + Math.sin(k) * 1.8, 1.8, 0, 7); c.fillStyle = k % 2 ? '#f0e2bd' : '#d8bf82'; c.fill(); }
  },
  202(c) {
    poly(c, [[-9.5, -37.5], [-10.5, -50], [-5.4, -44.5], [.5, -54], [6.4, -44.5], [11.5, -50], [10.5, -37.5]]); vol(c, '#d9a22e', [-10, -52, 11, -37], 1.1, .4);
    c.fillStyle = '#8c5f14'; c.fillRect(-9.4, -40, 19.8, 1); for (const [x, y, q, r] of [[.5, -43, '#a3302c', 2.2], [-6, -41.8, '#2f6f9f', 1.5], [7, -41.8, '#2f6f9f', 1.5]]) { c.beginPath(); c.arc(x, y, r, 0, 7); vol(c, q, [x - r, y - r, x + r, y + r], .7, .5); }
    for (const [x, y] of [[-10.5, -50.5], [.5, -54.5], [11.5, -50.5]]) { c.beginPath(); c.arc(x, y, 1.4, 0, 7); vol(c, '#f0cd6a', [x - 1, y - 1, x + 1, y + 1], .6); }
  },
  203(c) {
    c.beginPath(); c.moveTo(-10, -35.5); c.bezierCurveTo(-11, -50, 11, -51, 10.6, -35.5); c.closePath(); vol(c, '#5b4a86', [-10, -48, 10, -35], 1); c.strokeStyle = 'rgba(0,0,0,.25)'; c.lineWidth = .8; for (const q of [-4, 4]) { c.beginPath(); c.moveTo(.4, -46.6); c.quadraticCurveTo(q, -42, q * 1.1, -36); c.stroke(); }
    c.beginPath(); c.moveTo(4, -38); c.quadraticCurveTo(13, -39.5, 18.5, -34.6); c.quadraticCurveTo(11, -34.6, 4, -35); c.closePath(); vol(c, '#3f8f7a', [4, -39, 18, -34], 1); c.beginPath(); c.arc(.4, -46.8, 1.3, 0, 7); c.fillStyle = '#3f8f7a'; c.fill();
  },
};
function drawShades(c) {
  c.strokeStyle = '#161417'; c.lineWidth = 1.2; c.beginPath(); c.moveTo(0, -31.6); c.lineTo(-9.4, -31); c.stroke();
  for (const x of [.2, 6.2]) { rr(c, x, -33, 5.4, 4.6, [1, 1, 2.2, 2.2]); c.fillStyle = '#1a181d'; c.fill(); c.lineWidth = .8; c.strokeStyle = '#000'; c.stroke(); poly(c, [[x + .9, -29.4], [x + 3, -32.6], [x + 4.1, -32.6], [x + 1.7, -29.2]]); c.fillStyle = 'rgba(190,214,226,.45)'; c.fill(); }
}
function drawHandItem(c, id) {
  if (id === 250) {
    rr(c, -1.3, -18, 2.6, 23, 1.2); vol(c, '#7d5330', [-1.3, 0, 1.3, 0], .8); c.beginPath(); c.moveTo(-12, -11); c.quadraticCurveTo(-6, -20, 0, -20.6); c.quadraticCurveTo(6, -20, 12, -11); c.quadraticCurveTo(5, -16.4, 0, -16.4); c.quadraticCurveTo(-5, -16.4, -12, -11); vol(c, '#8f979c', [-12, -20, 12, -12], .9, .4); rr(c, -2.2, -21.4, 4.4, 6, 1); vol(c, '#5c6166', [-2, -21, 2, -15], .8);
  } else if (id === 251) {
    poly(c, [[-2.4, -6], [-2.4, -26], [0, -31], [2.4, -26], [2.4, -6]]); vol(c, '#a9b9bd', [-2.4, 0, 2.4, 0], .9, .45); c.strokeStyle = 'rgba(60,150,130,.9)'; c.lineWidth = .9; c.beginPath(); c.moveTo(0, -8); c.lineTo(0, -26); c.stroke();
    c.beginPath(); c.moveTo(-6.4, -7.4); c.quadraticCurveTo(0, -4.6, 6.4, -7.4); c.lineTo(5.6, -4.4); c.quadraticCurveTo(0, -2.4, -5.6, -4.4); c.closePath(); vol(c, '#c08f35', [-6, -7, 6, -3], .8); rr(c, -1.3, -3.6, 2.6, 7, 1); vol(c, '#4d2f45', [-1, 0, 1, 0], .7); c.beginPath(); c.arc(0, 4.4, 1.7, 0, 7); vol(c, '#c08f35', [-1, 3, 1, 6], .7);
  }
}
function drawWings(c, flap) {
  for (const [rot, col, sc] of [[-.2, '#c3ccd6', .84], [0, '#eceae4', 1]]) {
    c.save(); c.translate(-3.5, -17); c.rotate(-.3 - flap + rot); c.scale(sc, sc);
    for (let k = 7; k >= 0; k--) { const a = Math.PI + .72 - k * .17, L = 27 - k * 2.1; c.save(); c.translate(-2 - k * .5, k * .9 - 2); c.rotate(a); c.beginPath(); c.moveTo(0, -1.4); c.quadraticCurveTo(L * .6, -3, L, 0); c.quadraticCurveTo(L * .6, 2.6, 0, 1.6); c.closePath(); vol(c, col, [0, -3, L, 3], .7, .12); c.restore(); }
    c.beginPath(); c.ellipse(-5, -5, 7, 3.6, .7, 0, 7); vol(c, col, [-10, -9, 0, 0], .7, .15); c.restore();
  }
}
function drawCape(c, sway) {
  c.beginPath(); c.moveTo(-5.5, -20.5); c.lineTo(3, -20.5); c.quadraticCurveTo(0, -9, -3 - sway * .5, -2); c.quadraticCurveTo(-6 - sway * .7, -3.6, -9 - sway * .8, -1.6); c.quadraticCurveTo(-12 - sway, -3.6, -15 - sway, -2.6); c.quadraticCurveTo(-11, -11, -5.5, -20.5); vol(c, '#8e2f2a', [-4, -20, -13, 0], 1);
  c.strokeStyle = 'rgba(30,5,5,.35)'; c.lineWidth = 1; for (const k of [-4, -8]) { c.beginPath(); c.moveTo(-3 + k * .2, -18); c.quadraticCurveTo(-5 + k * .5, -10, k - 2 - sway * .8, -3.4); c.stroke(); }
}
function garment(c, id) {
  const col = ITEMS[id].col === '#9945ff' ? '#5b4a86' : ITEMS[id].col;
  if (ITEMS[id].slot === 'pants') { poly(c, [[-7.6, -11], [7.6, -11], [9, 11], [1.8, 11], [0, -3], [-1.8, 11], [-9, 11]]); vol(c, mix(col, '#4a4338', .25), [-8, -11, 8, 11], 1.3); c.strokeStyle = 'rgba(255,235,190,.4)'; c.lineWidth = 1; c.beginPath(); c.moveTo(-7.4, -8); c.lineTo(7.4, -8); c.stroke(); return; }
  poly(c, [[-5, -11], [5, -11], [13, -6], [10.6, 2], [7.6, .6], [7.6, 11], [-7.6, 11], [-7.6, .6], [-10.6, 2], [-13, -6]]); vol(c, mix(col, '#4a4338', .22), [-10, -11, 10, 11], 1.3);
  c.beginPath(); c.moveTo(-3.6, -11); c.quadraticCurveTo(0, -6.6, 3.6, -11); c.fillStyle = 'rgba(0,0,0,.4)'; c.fill(); if (id === 222) { rr(c, -4.6, 3, 9.2, 5, 1.5); c.fillStyle = 'rgba(0,0,0,.22)'; c.fill(); c.strokeStyle = '#6fbfa4'; c.lineWidth = 1.2; c.beginPath(); c.moveTo(-2, -8.4); c.lineTo(-2.4, -2); c.moveTo(2, -8.4); c.lineTo(2.4, -3); c.stroke(); }
}
function drawWearIcon(c, id, x, y, s) {
  const it = ITEMS[id]; c.save(); c.translate(x + s / 2, y + s / 2); c.scale(s / 32, s / 32);
  if (it.slot === 'hat') { c.translate(-.6, id === 201 ? 48.5 : id === 203 ? 41 : 45.5); HATS[id](c); }
  else if (it.slot === 'face') { c.scale(1.7, 1.7); c.translate(-3, 31); drawShades(c); }
  else if (it.slot === 'back') { if (id === 240) { c.scale(.95, .95); c.translate(13, 17); drawWings(c, 0); } else { c.scale(1.25, 1.25); c.translate(6, 11); drawCape(c, 0); } }
  else if (it.slot === 'hand') { c.translate(-7, 9); c.rotate(.7); drawHandItem(c, id); } else garment(c, id);
  c.restore();
}

// ======================= ICONS =======================
const iconCache = {};
function blockIcon(id) {
  const c = canvas(96), g = c.getContext('2d'); g.translate(PADT, PADT); stampTile(g, id, 0, 0, [1, 1, 1, 1], 0); if (id === 5) g.drawImage(turf(1), 0, -13); return c;
}
function drawIcon(c, id, x, y, s) {
  const it = ITEMS[id]; if (!it) return;
  if (id === 0) return drawFist(c, x, y, s); if (id === WRENCH) return drawWrench(c, x, y, s);
  if (it.type === 'seed') return drawSeed(c, id, x, y, s); if (it.type === 'wear') return drawWearIcon(c, id, x, y, s);
  if (OBJ[id]) { if (id === 8) c.drawImage(objImg(id), 0, 32, 128, 160, x + s * .1, y, s * .8, s); else c.drawImage(objImg(id), 0, 64, 128, 128, x, y, s, s); if (id === 24) flame(c, x + s * .5, y + s * .36, s / 32, 0); return; }
  const im = (iconCache[id] ||= blockIcon(id)), k = s / 64; c.drawImage(im, 0, 0, 96, 96, x + s * .06 - 16 * k * .88, y + s * .06 - 16 * k * .88, 96 * k * .88, 96 * k * .88);
}
function flame(c, x, y, s, t) {
  const f = (w, h, col) => { const k = Math.sin(t / 90 + w) * .6 + Math.sin(t / 53) * .4; c.beginPath(); c.moveTo(x - w * s, y); c.bezierCurveTo(x - w * s * 1.3, y - h * .5 * s, x + (k - .5) * s, y - h * .6 * s, x + k * 1.4 * s, y - h * s); c.bezierCurveTo(x + w * s * .9, y - h * .6 * s, x + w * s * 1.3, y - h * .3 * s, x + w * s, y); c.quadraticCurveTo(x, y + 2.4 * s, x - w * s, y); c.fillStyle = col; c.fill(); };
  f(3.6, 12, '#c9461a'); f(2.6, 8.6, '#f39a32'); f(1.4, 5, '#fff0b4');
}

// ======================= TREES =======================
const leafCol = (id) => { const it = ITEMS[id]; return { 1: '#5f7d35', 5: '#6f9c3a', 2: '#6d7f72', 3: '#b5532a', 20: '#5b5a3c' }[id] || mix(it.col, '#577a35', it.type === 'bg' ? .55 : .42); };
const treeCache = new Map();
const TREE_W = 120, TREE_H = 150;            // 2px per world unit; trunk base at the bottom centre
function treeImg(species, from, stage, v) {
  const key = species + '|' + (from || '') + '|' + stage + '|' + v; if (treeCache.has(key)) return treeCache.get(key);
  const c = canvas(TREE_W, TREE_H), g = c.getContext('2d'), r = rng(species * 131 + v * 977 + 11), a = leafCol(species), pal = from ? [a, leafCol(from[0]), leafCol(from[1])] : [a];
  g.translate(TREE_W / 2, TREE_H - 2); g.lineCap = 'round';
  const bark = mix(from ? '#6b4d3a' : '#5e4530', ITEMS[species].col, .14);
  if (stage === 0) {
    g.strokeStyle = '#5c7a35'; g.lineWidth = 3; g.beginPath(); g.moveTo(0, 0); g.quadraticCurveTo(1, -8, 0, -16); g.stroke();
    for (const s of [-1, 1]) { g.beginPath(); g.moveTo(0, -15); g.quadraticCurveTo(s * 7, -25, s * 15, -20); g.quadraticCurveTo(s * 9, -11, 0, -15); vol(g, pal[s < 0 ? 0 : pal.length - 1], [-14, -24, 14, -12], 1.2); }
    treeCache.set(key, c); return c;
  }
  const ht = [0, 34, 56, 74][stage], sp = [0, 15, 27, 38][stage], tw = [0, 3, 5.5, 8][stage], tips = [], lean = (r() - .5) * 8;
  const limb = (x0, y0, x1, y1, w0, w1) => { const mx = (x0 + x1) / 2 + (r() - .5) * 6, my = (y0 + y1) / 2, N = 12; for (let pass = 0; pass < 2; pass++) for (let i = 0; i < N; i++) { const t = i / N, q = (i + 1.2) / N, P = (k) => [(1 - k) * (1 - k) * x0 + 2 * k * (1 - k) * mx + k * k * x1, (1 - k) * (1 - k) * y0 + 2 * k * (1 - k) * my + k * k * y1], A = P(t), B = P(q), w = w0 + (w1 - w0) * t; g.lineWidth = pass ? w * .5 : w + 1.6; g.strokeStyle = pass ? shade(bark, .16) : shade(bark, -.42); g.beginPath(); g.moveTo(A[0] - (pass ? w * .16 : 0), A[1]); g.lineTo(B[0] - (pass ? w * .16 : 0), B[1]); g.stroke(); } };
  limb(0, 0, lean, -ht * .66, tw * 1.35, tw * .75); for (const s of [-1, 1]) if (stage > 1) { g.strokeStyle = shade(bark, -.3); g.lineWidth = tw * .7; g.beginPath(); g.moveTo(0, -3); g.quadraticCurveTo(s * tw * .7, -1, s * tw * 1.1, 0); g.stroke(); }
  const nb = [0, 2, 4, 6][stage];
  for (let i = 0; i < nb; i++) { const s = i % 2 ? 1 : -1, y0 = -ht * (.36 + .3 * i / nb), x1 = lean + s * sp * (.45 + r() * .4), y1 = y0 - ht * (.18 + r() * .22); limb(lean * .5, y0, x1, y1, tw * .5, tw * .2); tips.push([x1, y1]); }
  tips.push([lean, -ht * .86], [lean - sp * .3, -ht * .8], [lean + sp * .34, -ht * .78], [lean, -ht * 1.04]);
  const leaves = [], per = [0, 26, 46, 62][stage], cr = sp * .5;
  for (const [tx, ty] of tips) for (let i = 0; i < per; i++) { const q = r() * 6.283, d = Math.sqrt(r()) * cr, x = tx + Math.cos(q) * d, y = ty + Math.sin(q) * d * .8, lit = clamp(.5 + (-(x - tx) * .4 - (y - ty)) / cr * .5 - (y + ht * .8) / ht * .35 + (r() - .5) * .25); leaves.push([x, y, lit, r() * 3.14, r()]); }
  leaves.sort((p, q) => p[2] - q[2]);
  for (const [x, y, lit, rot, k] of leaves) { const col = pal[Math.floor(k * pal.length)]; g.beginPath(); g.ellipse(clamp(x, -56, 56), y, 4.6, 2.7, rot, 0, 7); g.fillStyle = lit < .5 ? shade(col, -(.62 - lit * 1.05)) : shade(col, (lit - .5) * .62); g.fill(); }
  treeCache.set(key, c); return c;
}
function drawTree(c, t, tx, ty, now, clock) {
  const prog = Math.min(1, (clock - t.t) / SG.growMs(t.s)), stage = prog >= .75 ? 3 : Math.floor(prog * 4), v = Math.floor(hash01(tx, ty, 9) * 3), x = tx * TS + 16, y = ty * TS + 32;
  c.save(); c.translate(x, y + 1); c.transform(1, 0, Math.sin(now / 1100 + tx * 1.7) * .035 * (stage ? 1 : .5), 1, 0, 0);
  const k = .8 + prog * .2; c.scale((v & 1 ? -1 : 1) * k, k); c.drawImage(treeImg(t.s, t.from, stage, v), -TREE_W / 4, -TREE_H / 2 + 1, TREE_W / 2, TREE_H / 2);
  if (prog >= 1) for (const [fx, fy, q] of [[-11, -21, 0], [9, -27, 1], [2, -15, 2], [-3, -34, 3]]) { c.save(); c.translate(fx, fy); c.rotate(Math.sin(now / 520 + q + tx) * .14); c.strokeStyle = '#4b3522'; c.lineWidth = .8; c.beginPath(); c.moveTo(0, -5.5); c.lineTo(0, -8); c.stroke(); drawIcon(c, t.s, -5, -5.5, 10); c.restore(); }
  c.restore();
}

// ======================= CHARACTERS =======================
const SKINS = ['#e8b58d', '#d59a70', '#b97a50', '#8d5836', '#f0c6a4'], HAIR = ['#3a2417', '#1d1716', '#7a4a22', '#b98a45', '#8b3b1f', '#5b5450'];
// Two-bone limbs: feet follow a path on the ground and the knees bend to reach them, so the legs work like legs.
const DOWN = Math.PI / 2, mixN = (a, b, t) => a + (b - a) * t, easeOut = (t) => 1 - (1 - t) * (1 - t);
function bone(c, pts, w, col, line = .95) {
  const run = () => { c.beginPath(); c.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) c.lineTo(pts[i][0], pts[i][1]); };
  c.lineCap = c.lineJoin = 'round'; run(); c.lineWidth = w + line * 2; c.strokeStyle = shade(col, -.68); c.stroke(); run(); c.lineWidth = w; c.strokeStyle = shade(col, -.12); c.stroke();
  c.save(); c.translate(-w * .16, -w * .1); run(); c.lineWidth = w * .46; c.strokeStyle = shade(col, .14); c.stroke(); c.restore();
}
function drawLeg(c, hx, hy, foot, far, pants) {
  const L = 5.3, ax = foot.x, ay = foot.y - 2.6; let dx = ax - hx, dy = ay - hy, d = Math.hypot(dx, dy); const m = L * 2 - .05; if (d > m) { dx *= m / d; dy *= m / d; d = m; }
  const a = Math.atan2(dy, dx) - Math.acos(clamp(d / (2 * L), -1, 1)), kx = hx + Math.cos(a) * L, ky = hy + Math.sin(a) * L, ex = hx + dx, ey = hy + dy;
  bone(c, [[hx, hy], [kx, ky], [ex, ey]], 4.5, far ? shade(pants, -.28) : pants);
  c.save(); c.translate(ex, ey); c.rotate(foot.r); c.beginPath(); c.moveTo(-2.9, -1.7); c.lineTo(2.1, -1.7); c.quadraticCurveTo(5.7, -.9, 5.7, 1.7); c.lineTo(5.7, 2.5); c.lineTo(-3, 2.5); c.closePath(); vol(c, far ? '#35251a' : '#543925', [-3, -2, 5, 3], .95); c.fillStyle = far ? '#1b120d' : '#241811'; c.fillRect(-2.9, 1.7, 8.5, 1); c.restore();
}
function drawArm(c, x, y, th, bend, stretch, sleeve, skin, long, item, itemRot) {
  const U = 5.2, F = 5 + stretch, ex = x + Math.sin(th) * U, ey = y + Math.cos(th) * U, q = th + bend, hx = ex + Math.sin(q) * F, hy = ey + Math.cos(q) * F;
  if (item) { c.save(); c.translate(hx, hy); c.rotate(-q + itemRot); drawHandItem(c, item); c.restore(); }
  if (long) bone(c, [[x, y], [ex, ey], [mixN(ex, hx, .72), mixN(ey, hy, .72)]], 4, sleeve); else { bone(c, [[ex, ey], [hx, hy]], 3.1, skin); bone(c, [[x, y], [mixN(x, ex, .9), mixN(y, ey, .9)]], 4.3, sleeve); }
  c.beginPath(); c.arc(hx, hy, 2.5, 0, 7); vol(c, skin, [hx - 2, hy - 2, hx + 2, hy + 2], .9);
}
// Where a foot is at one moment of the run: planted and sliding back, then lifted and swung through.
function stepAtPhase(ph, reach) {
  const u = ((ph / 6.2832) % 1 + 1) % 1; if (u < .44) return { x: reach * (1 - 2 * u / .44), y: 0, r: u > .34 ? (u - .34) * 5 : 0 };
  const t = (u - .44) / .56, e = t * t * (3 - 2 * t); return { x: reach * (2 * e - 1), y: -Math.sin(t * Math.PI) * 6.4 * (1 - .25 * t), r: t < .6 ? mixN(.55, -.1, t / .6) : mixN(-.1, -.32, (t - .6) / .4) };
}
function drawAvatar(c, p, now, opts = {}) {
  const h = strHash(p.name), skin = SKINS[h % 5], hair = HAIR[(h >>> 4) % 6], style = (h >>> 8) % 4, wr = p.worn || {}, em = p.emote && now - p.emote.t < 2600 ? p.emote.e : null, T = now + (p.seed || 0);
  const run = p.run || 0, air = p.airK || 0, vy = p.vyS || 0, up = clamp(-vy / 320), dn = clamp(vy / 420), ph = p.walk || 0, idle = (1 - run) * (1 - air), breath = Math.sin(T / 560), ds = Math.sin(now / 110);
  const dye = (id) => (ITEMS[id]?.col ? mix(ITEMS[id].col === '#9945ff' ? '#5b4a86' : ITEMS[id].col, '#4a4338', .22) : null), shirt = dye(wr.shirt) || '#a08d6c', pants = dye(wr.pants) || '#54483d';
  let bob = -Math.abs(Math.sin(ph + .5)) * 2.1 * run * (1 - air) + breath * .35 * idle; if (em === 'dance') bob = -Math.abs(ds) * 3; if (em === 'laugh') bob = -Math.abs(Math.sin(now / 70)) * 1.5; if (em === 'cry') bob = 1.2;
  // punching: a short wind-up, a fast strike, an easy return. Tools swing in an arc.
  const pt = now - (p.punchT || -1e9), hit = pt < 210, k = pt / 210, tool = wr.hand, aim = DOWN - (p.punchA || 0), ext = hit ? (k < .3 ? easeOut(k / .3) : 1 - Math.pow((k - .3) / .7, 1.6)) : 0;
  const sq = clamp(p.sq || 0, -.22, .3), fs = p.fs ?? (p.f || 1), sc = opts.scale || .82;
  c.save(); if (opts.at) c.translate(opts.at[0], opts.at[1]); else c.translate(p.x + 10, p.y + 30);
  if (!opts.at) { const gd = p.g ? 0 : p.gd ?? 999; if (gd < 150) { const s = 1 - gd / 190; c.fillStyle = `rgba(0,0,0,${.3 * s})`; c.beginPath(); c.ellipse(0, gd + .4, 10.5 * s, 2.3 * s, 0, 0, 7); c.fill(); } }
  c.scale((Math.abs(fs) < .3 ? .3 * (p.f || 1) : fs) * sc * (1 + sq * .7), sc * (1 - sq)); c.rotate(clamp(p.lean || 0, -.22, .22));
  if (wr.back === 240) drawWings(c, air > .4 ? (p.glide ? .5 + Math.sin(now / 160) * .08 : Math.sin(now / 62) * .5) : Math.sin(now / 700) * .1);
  if (wr.back === 241) { c.save(); c.translate(-3, -20.5 + bob); c.rotate(clamp((p.capeR || 0), -.2, 1.1)); c.translate(3, 20.5); drawCape(c, clamp(run * 3 + Math.sin(now / (run > .3 ? 95 : 340)) * (1 + run), 0, 7)); c.restore(); }
  // legs
  const hipY = -11.4 + bob * .8 + sq * 3, feet = [0, 1].map((n) => {
    const s = stepAtPhase(ph + n * Math.PI, 8.4), still = n ? -3.1 : 2.6, a = n ? { x: mixN(-4.6, -6.4, dn), y: mixN(-1.2, -2.6, up), r: mixN(.75, .25, dn) } : { x: mixN(4.4, 3.4, dn), y: mixN(-5.6, -.6, Math.max(dn, 1 - up)), r: mixN(.1, .35, up) };
    if (em === 'dance') return { x: still, y: -Math.max(0, n ? ds : -ds) * 4, r: Math.max(0, n ? ds : -ds) * .5 };
    return { x: mixN(mixN(still, s.x, run), a.x, air), y: mixN(s.y * run, a.y, air), r: mixN(s.r * run, a.r, air) };
  });
  const sw = Math.sin(ph + .4), look = p.look || 0, twist = ext * (tool ? .5 : 1.5), long = wr.shirt === 222;
  const rest = (n) => {                          // shoulder angle (0 hangs down, positive is forward) and elbow bend
    const s = n ? 1 : -1; let r = [mixN(s * .1 + breath * .03, s * sw * 1.02 - .08, run), mixN(.26, 1.25 + s * sw * .3, run)];
    const a = n ? [mixN(-.9, -2.1 + Math.sin(now / 75) * .16, dn), mixN(.8, .3, dn)] : [mixN(1.5, 2.1 - Math.sin(now / 75) * .16, dn), mixN(.9, .35, dn)]; if (p.glide) { a[0] = n ? -1.35 : 1.35; a[1] = .1; }
    r = [mixN(r[0], a[0], air), mixN(r[1], a[1], air)];
    if (em === 'cheer') r = [(n ? -2.4 : 2) + Math.sin(now / 110 + n) * .22, n ? -.2 : .3]; if (em === 'dance') r = [s * ds * 1.2 + .4, 1.4]; if (em === 'laugh') r = [.55, 1.75]; if (em === 'cry') r = [1.75, 1.35]; if (em === 'wave' && !n) r = [1.75, .7 + Math.sin(now / 85) * .4];
    return r;
  };
  { const [t, b] = rest(1); drawArm(c, -2.6 - twist * .4, -19.6 + bob, t - ext * .5, b + ext * .4, 0, shade(shirt, -.24), shade(skin, -.16), long); }
  drawLeg(c, -1.7, hipY, feet[1], 1, pants); drawLeg(c, 1.5, hipY, feet[0], 0, pants);
  c.save(); c.translate(twist * .5, bob); c.rotate(run * .05 + ext * .05);
  // torso
  c.beginPath(); c.moveTo(-3.4, -22.8); c.quadraticCurveTo(-6.6, -22.4, -6.6, -19); c.quadraticCurveTo(-5.7, -14.6, -5.9, -9.6); c.quadraticCurveTo(0, -8.4, 5.7, -9.6); c.quadraticCurveTo(6.8, -15, 6.3, -19.4); c.quadraticCurveTo(6, -22.4, 3.4, -22.8); c.closePath(); vol(c, shirt, [-6, -22, 7, -9], 1.05, .2);
  c.strokeStyle = shade(shirt, -.3); c.lineWidth = .7; c.globalAlpha *= .8; c.beginPath(); c.moveTo(-4.6, -12.4); c.quadraticCurveTo(-1.6, -13.4, 0, -12.2); c.moveTo(4.9, -17.6); c.quadraticCurveTo(3.8, -16, 4.6, -14.4); c.stroke(); c.globalAlpha /= .8;
  c.beginPath(); c.moveTo(-5.9, -11.3); c.quadraticCurveTo(0, -10, 5.9, -11.3); c.lineTo(5.8, -9.2); c.quadraticCurveTo(0, -7.9, -6, -9.2); c.closePath(); vol(c, '#3a281c', [-6, -11, 6, -8], .7); rr(c, .9, -10.9, 2.9, 2.5, .5); vol(c, '#c39a45', [1, -11, 4, -8], .6);
  if (long) { c.strokeStyle = '#6fbfa4'; c.lineWidth = .9; c.beginPath(); c.moveTo(1.2, -21); c.lineTo(1, -16); c.moveTo(3.8, -21); c.lineTo(4, -16.6); c.stroke(); c.beginPath(); c.ellipse(-3.4, -21.8, 3.6, 2, -.2, 0, 7); vol(c, shade(shirt, -.15), [-6, -23, 0, -20], .8); }
  else { c.beginPath(); c.moveTo(-.6, -22.6); c.lineTo(2.4, -18.9); c.lineTo(4.2, -22.6); c.closePath(); c.fillStyle = shade(skin, -.12); c.fill(); c.strokeStyle = shade(shirt, -.42); c.lineWidth = .8; c.stroke(); c.beginPath(); c.moveTo(2.4, -18.9); c.lineTo(2.5, -12); c.stroke(); }
  c.fillStyle = shade(skin, -.3); c.fillRect(-1.9, -24.2, 4.8, 2.6);
  // head
  c.translate(.2, -1.2); c.translate(0, -22); c.rotate(clamp(look, -.5, .5) * .32 - run * .04 - air * (dn * .06 - up * .06) + (em === 'laugh' ? -.16 : em === 'cry' ? .22 : em === 'dance' ? ds * .1 : 0)); c.scale(.93, .93); c.translate(0, 22);
  c.beginPath(); c.moveTo(-8.5, -31.2); c.bezierCurveTo(-8.8, -40.8, 9.2, -40.8, 9.5, -31.4); c.bezierCurveTo(9.8, -27, 8, -23.6, 4.6, -22); c.bezierCurveTo(2.6, -21.1, .4, -21.3, -1.6, -22.2); c.bezierCurveTo(-5.4, -23.6, -8.2, -26, -8.5, -31.2); vol(c, skin, [-6, -40, 8, -21], 1.05, .17);
  c.beginPath(); c.ellipse(-3, -28.8, 1.7, 2.4, -.1, 0, 7); vol(c, shade(skin, -.06), [-4, -31, -1, -27], .8); c.strokeStyle = shade(skin, -.35); c.lineWidth = .6; c.beginPath(); c.arc(-2.9, -28.7, .8, 1.2, 4.4); c.stroke();
  c.fillStyle = 'rgba(196,78,58,.24)'; c.beginPath(); c.ellipse(1.7, -26.2, 1.9, 1.2, 0, 0, 7); c.ellipse(8, -26.4, 1.1, 1.1, 0, 0, 7); c.fill();
  const hurt = p.hurtT && now - p.hurtT < 350, blink = T % 4100 < 120 || em === 'laugh' || em === 'cry' || hurt, iris = ['#4a2f1c', '#3a6180', '#4c6f3e'][h % 3], lx = .45, ly = clamp(look, -1, 1) * .8 + dn * air * .4;
  for (const [ex, ew] of [[2.7, 1.85], [7.1, 1.55]]) {
    if (blink) { c.strokeStyle = '#2a1712'; c.lineWidth = 1; c.beginPath(); c.moveTo(ex - 1.6, -30.2); c.quadraticCurveTo(ex, em === 'laugh' ? -31.8 : -29.2, ex + 1.6, -30.2); c.stroke(); continue; }
    c.save(); c.beginPath(); c.ellipse(ex, -30.4, ew, 2.55, 0, 0, 7); c.fillStyle = '#fbf6ec'; c.fill(); c.clip(); c.fillStyle = iris; c.beginPath(); c.arc(ex + lx, -30.1 + ly, 1.5, 0, 7); c.fill(); c.fillStyle = '#150d0a'; c.beginPath(); c.arc(ex + lx + .1, -30.1 + ly, .8, 0, 7); c.fill(); c.fillStyle = 'rgba(60,30,20,.22)'; c.fillRect(ex - 3, -33.2, 6, 1.3); c.restore();
    c.fillStyle = '#fff'; c.beginPath(); c.arc(ex + lx - .5, -31 + ly * .6, .55, 0, 7); c.fill(); c.strokeStyle = '#2b1812'; c.lineWidth = .95; c.beginPath(); c.ellipse(ex, -30.4, ew, 2.55, 0, Math.PI * 1.1, Math.PI * 1.92); c.stroke();
  }
  const by = hit || hurt ? .7 : air * dn ? -1 : 0; c.strokeStyle = shade(hair, -.25); c.lineWidth = 1.25; c.beginPath(); c.moveTo(.9, -34.1 + (by > 0 ? 0 : by)); c.quadraticCurveTo(2.6, -35 + by, 4.3, -34.4 + by); c.moveTo(6, -34.4 + by); c.quadraticCurveTo(7.4, -34.9 + by, 8.7, -34 + (by > 0 ? 0 : by)); c.stroke();
  c.strokeStyle = shade(skin, -.42); c.lineWidth = .9; c.beginPath(); c.moveTo(5.3, -28.8); c.quadraticCurveTo(6.5, -27.5, 5.2, -27.2); c.stroke();
  c.strokeStyle = '#6e3026'; c.fillStyle = '#6b2620'; c.lineWidth = 1; c.beginPath();
  if (em === 'laugh' || em === 'cheer') { c.moveTo(2.8, -25.6); c.quadraticCurveTo(5, -25, 7.2, -25.8); c.quadraticCurveTo(5.4, -21.8, 2.8, -25.6); c.fill(); } else if (hurt || (air > .5 && dn > .75)) { c.ellipse(5, -24.6, 1.2, 1.5, 0, 0, 7); c.fill(); } else if (em === 'cry') { c.moveTo(3.2, -24.2); c.quadraticCurveTo(5, -25.6, 6.6, -24.2); } else if (hit) { c.moveTo(3.6, -24.8); c.lineTo(6.6, -25); } else { c.moveTo(3, -25.2); c.quadraticCurveTo(5, -23.8, 7, -25.4); } c.stroke();
  if (em === 'cry') { c.fillStyle = '#9fd0e6'; for (const ex of [2.6, 7.2]) { c.beginPath(); c.ellipse(ex, -28 + (now / 40 % 8), .8, 1.3, 0, 0, 7); c.fill(); } }
  // hair
  c.beginPath(); const hatOn = wr.hat && wr.hat !== 202, flick = (p.capeR || 0) * 2.4;
  if (style === 3) { c.moveTo(-8.9, -25); c.bezierCurveTo(-11.5, -42, 6, -43, 9.4, -34.6); c.quadraticCurveTo(4, -37.4, 0, -35.8); c.quadraticCurveTo(-3.6, -34, -3.8, -29); c.quadraticCurveTo(-3.8, -21, -7.6 - flick, -18.6 - flick * .5); c.quadraticCurveTo(-10 - flick, -21, -8.9, -25); }
  else if (style === 2) { c.moveTo(-8.8, -29); c.bezierCurveTo(-10, -38, -6, -41.6, 0, -41.2); c.bezierCurveTo(5, -41.4, 9.4, -39.4, 9.8, -34); c.quadraticCurveTo(3, -37, -3, -35); c.quadraticCurveTo(-4.4, -32, -4.2, -28); c.closePath(); }
  else if (style === 1) { c.moveTo(-9, -28); c.lineTo(-10.6 - flick, -34); c.lineTo(-8, -36.6); c.lineTo(-9 - flick, -41); c.lineTo(-4, -40.4); c.lineTo(-1 - flick * .6, -44); c.lineTo(2.4, -40.8); c.lineTo(7, -42.6); c.lineTo(7.6, -38.6); c.lineTo(10.4, -36); c.lineTo(5.4, -36.6); c.lineTo(3, -34.4); c.lineTo(.4, -36); c.lineTo(-3.4, -33.4); c.lineTo(-4.4, -28); c.closePath(); }
  else { c.moveTo(-9, -26.4); c.bezierCurveTo(-11, -40, -3, -42.4, 3, -41.4); c.bezierCurveTo(9, -40.8, 10.6, -37, 9.6, -32.6); c.bezierCurveTo(7.6, -36.6, 2, -36.4, -1, -36.8); c.bezierCurveTo(-3.6, -35, -4.2, -31, -4.6, -27); c.closePath(); }
  c.save(); if (hatOn) { c.save(); c.clip(); c.beginPath(); c.rect(-14, -37, 30, 24); vol(c, hair, [-9, -42, 6, -24], 0, .2); c.restore(); } else { vol(c, hair, [-9, -42, 6, -24], 1.05, .24); c.clip(); c.lineCap = 'round'; c.lineWidth = .8; c.strokeStyle = shade(hair, .26); c.beginPath(); c.moveTo(-6.4, -35); c.quadraticCurveTo(-4.6, -39, .4, -39.4); c.moveTo(-6.6, -31); c.quadraticCurveTo(-6.4, -34.6, -4.4, -36.6); c.stroke(); c.strokeStyle = shade(hair, -.35); c.beginPath(); c.moveTo(-5.6, -28); c.quadraticCurveTo(-6, -33, -3, -36); c.moveTo(1, -37); c.quadraticCurveTo(4, -39, 8, -36.6); c.stroke(); } c.restore();
  if (wr.face === 210) drawShades(c); if (wr.hat && HATS[wr.hat]) HATS[wr.hat](c);
  c.restore();
  // near arm, with whatever it is holding
  let [th, bd] = rest(0), rot = 1.07;
  if (hit && tool) {
    const s = k < .5 ? easeOut(k / .5) : 1, back = k > .6 ? (k - .6) / .4 : 0, sweep = aim + 1.5 - s * 2.1; th = mixN(sweep, th, back * back); bd = mixN(.15, bd, back); rot = mixN(2.5, 1.07, back);
    if (k > .08 && k < .72) { const a1 = DOWN - (sweep + .1), a0 = DOWN - (aim + 1.5); c.save(); c.translate(2.8, -19.6 + bob); c.beginPath(); c.arc(0, 0, 33, a0, a1); c.arc(0, 0, 17, a1, a0, true); c.closePath(); c.fillStyle = `rgba(255,250,232,${.3 * (1 - k / .72)})`; c.fill(); c.restore(); }
  } else if (hit) { const w = k < .12 ? 1 - k / .12 : 0; th = mixN(th, aim, Math.min(1, ext * 1.4)) - w * .5; bd = mixN(bd, 0, ext) + w * .8; }
  drawArm(c, 2.8 + twist, -19.6 + bob, th, bd, em === 'wave' || em === 'cheer' ? 4 : tool ? 0 : ext * 3.4, shirt, skin, long, tool, rot); c.restore();
}
