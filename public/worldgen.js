// World generator, shared by the server (new worlds) and the client (the landscape behind the menus).
(function (root) {
  const SG = typeof module !== 'undefined' ? require('./items.js') : root.SG;
  const { W, H } = SG;
  const lerp = (a, b, t) => a + (b - a) * t, ss = (t) => t * t * (3 - 2 * t);

  function genWorld(name, rnd = Math.random) {
    const ri = (a, b) => a + Math.floor(rnd() * (b - a + 1));
    const noise1 = (step) => { const v = Array.from({ length: Math.ceil(W / step) + 2 }, rnd); return (x) => { const i = Math.floor(x / step); return lerp(v[i], v[i + 1], ss(x / step - i)); }; };
    const noise2 = (step) => {
      const cw = Math.ceil(W / step) + 2, v = Array.from({ length: cw * (Math.ceil(H / step) + 2) }, rnd);
      return (x, y) => {
        const i = Math.floor(x / step), j = Math.floor(y / step), u = ss(x / step - i), k = ss(y / step - j);
        return lerp(lerp(v[j * cw + i], v[j * cw + i + 1], u), lerp(v[(j + 1) * cw + i], v[(j + 1) * cw + i + 1], u), k);
      };
    };
    const fg = new Array(W * H).fill(0), bg = new Array(W * H).fill(0), trees = {}, at = (x, y) => y * W + x;
    const DX = 50, big = noise1(24), mid = noise1(9), small = noise1(4), soil = noise1(7);
    const surf = [];
    for (let x = 0; x < W; x++) surf[x] = Math.round(17 + big(x) * 11 + mid(x) * 4 + small(x) * 1.6);
    for (let x = 0; x < W; x++) {                       // flat clearing around the door
      const d = Math.abs(x - DX); if (d < 9) surf[x] = Math.round(lerp(surf[DX], surf[x], d < 4 ? 0 : (d - 3) / 6));
    }

    const rocky = noise2(6), rocky2 = noise2(3), sandy = noise2(8), tunnel = noise2(9), tunnel2 = noise2(5);
    for (let x = 0; x < W; x++) for (let y = surf[x]; y < H; y++) {
      const i = at(x, y), d = y - surf[x], depth = d / (H - surf[x]);
      if (d > 0) bg[i] = 20;
      if (y >= H - 2) { fg[i] = 4; continue; }
      const r = rocky(x, y) * .65 + rocky2(x, y) * .35;
      let v = 1;
      if (d === 0) v = 5;
      else if (d > 3 + soil(x) * 4 && r > .58 - depth * .42) v = 2;
      if (d > 0 && v === 1 && sandy(x, y) > .72) v = 10;
      if (v === 2 && d < 14 && rocky2(x + .5, y) > .66) v = 19;
      if (d > 7 && y < H - 4) {
        const t = Math.abs(tunnel(x, y) - .5) + Math.abs(tunnel2(x, y) - .5) * .35;
        if (t < .075 + depth * .02) v = 0;
      }
      fg[i] = v;
    }
    // ore veins
    const vein = (id, count, size, y0, y1) => {
      for (let c = 0; c < count; c++) {
        let x = ri(3, W - 4), y = ri(y0, y1);
        for (let s = 0; s < size; s++) { if (fg[at(x, y)] === 2 || fg[at(x, y)] === 1) fg[at(x, y)] = id; x = Math.max(1, Math.min(W - 2, x + ri(-1, 1))); y = Math.max(y0, Math.min(H - 4, y + ri(-1, 1))); }
      }
    };
    vein(12, 9, 9, 36, H - 5); vein(13, 6, 6, 46, H - 5); vein(16, 4, 7, 48, H - 4);
    // lava pools on deep cave floors, glowcaps on the drier ones
    for (let y = 30; y < H - 3; y++) for (let x = 1; x < W - 1; x++) {
      const i = at(x, y);
      if (fg[i] || !SG.isSolid(fg[i + W])) continue;
      if (y > 47 && SG.isSolid(fg[i - 1]) || (y > 47 && fg[i - 1] === 3)) { if (rnd() < .7) { fg[i] = 3; continue; } }
      if (rnd() < .13) fg[i] = 27;
    }
    const door = { x: DX, y: surf[DX] - 1 };
    fg[at(DX, door.y)] = 8; fg[at(DX, door.y + 1)] = 4;   // the door always stands on bedrock
    for (let x = 2; x < W - 2; x++) {
      const i = at(x, surf[x] - 1);
      if (fg[i] || Math.abs(x - DX) < 3) continue;
      const r = rnd();
      if (r < .1) trees[i] = { s: r < .05 ? 5 : r < .085 ? 1 : 2, t: 0 };
      else if (r < .2) fg[i] = 26;
    }
    return { name, fg, bg, trees, drops: {}, owner: null, door, nextDrop: 1 };
  }
  if (typeof module !== 'undefined') module.exports = { genWorld }; else root.genWorld = genWorld;
})(this);
