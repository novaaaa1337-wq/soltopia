// The tutorial: a hands-on tour for new players. Each step waits until the thing has actually been done.
// Progress is kept on the account: a step number, or -1 once finished or skipped. Accounts without one never see it.
const guide = { step: null, done: 0, base: {}, tree: -1, mark: null, sig: '' };
const slotSel = (id) => `#invGrid .slot[title="${ITEMS[id].name}"]`;
const by = (keys, touch) => (isTouch() ? touch : keys);
const canBuild = () => !world || !world.owner || world.owner === myName;

// What to do with an item: first pick it from the bar, then use it on the marked spot.
const withItem = (id, text, mark) => (selected === id ? { text, mark } : { text: `Pick <b>${ITEMS[id].name}</b> from the bar at the bottom.`, glow: slotSel(id) });
const myTree = (seed) => { const t = world?.trees[guide.tree]; return t && !t.from && t.s === seed ? t : null; };
const STEPS = [
  { title: 'Pick a world', when: () => !!world, show: () => ({ text: 'Every picture is a world you can visit. For a fresh one of your own, press <b>Surprise me</b>.', glow: '#wrandom' }) },
  { title: 'Walk around', when: () => me.walk - guide.base.walk > 9, show: () => ({ text: by('Hold <b>A</b> or <b>D</b> to run. The arrow keys work too.', 'Slide your thumb on the pad at the bottom left.'), glow: '#pad' }) },
  { title: 'Jump', when: () => me.jumps > 0, show: () => ({ text: by('Press <b>Space</b>. Tap it for a hop, hold it to go higher.', 'Tap the jump button. Hold it to go higher.'), glow: '[data-k=jump]' }) },
  { title: 'Break a block', build: 1, when: () => guide.base.broke, show: () => withItem(0, by('Click the marked block and hold until it breaks.', 'Tap the marked block and hold until it breaks.'), spot('dig')) },
  { title: 'Collect a drop', build: 1, when: () => guide.base.got, show: () => ({ text: 'Blocks leave gems, seeds or themselves behind. Break a few, then walk over whatever falls out.', mark: Object.keys(world.drops).length ? nearDrop() : selected === 0 ? spot('dig') : null }) },
  { title: 'Place a block', build: 1, can: () => inv[1] > 0, when: () => guide.base.placed, show: () => withItem(1, by('Click the marked spot to put it down.', 'Tap the marked spot to put it down.'), spot('put')) },
  { title: 'Plant a seed', build: 1, can: () => inv[1001] > 0, when: () => guide.base.planted, show: () => withItem(1001, 'Plant it on the marked spot. Trees grow more of whatever they came from.', spot('put')) },
  { title: 'Harvest it', build: 1, can: () => !!myTree(1) || inv[1001] > 0, when: () => guide.base.harvest, show: () => {
    const t = myTree(1); if (!t) return withItem(1001, 'That tree is gone. Plant another one.', spot('put'));
    if (!ripe(t)) return { text: `It's growing. Ready in <b>${fmtTime(SG.growMs(1) - (sNow() - t.t))}</b>. Don't punch it yet.`, mark: guide.tree };
    return withItem(0, 'It has fruit on it, so it\'s ready. Punch the tree until it falls.', guide.tree); } },
  { title: 'Splice two seeds', build: 1, can: () => inv[1001] > 0 && (!!myTree(5) || inv[1005] > 0), when: () => guide.base.spliced, show: () => {
    const t = myTree(5); if (!t || ripe(t)) return withItem(1005, 'Two different seeds make something new. Plant this one first.', spot('put'));
    return withItem(1001, 'Now plant it <b>on the same tree</b> while it\'s still small.', guide.tree); } },
  { title: 'Your backpack', when: () => invOpen, show: () => ({ text: by('Everything you own is in here. Open it with the arrow, or press <b>B</b>.', 'Everything you own is in here. Tap the arrow to open it.'), glow: '#invToggle' }) },
  { title: 'The store', when: () => isOpen('store'), show: () => ({ text: 'Gems buy <b>Solana Locks</b>, and locks buy everything else. Open the store for a look.', glow: '#storeBtn' }) },
  { title: 'That\'s the basics', last: 1, when: () => false, show: () => ({ text: `Place a <b>Solana Lock</b> to make a world yours, so only you can build there. Hold the <b>Wrench</b> and click the wrench by a name to meet someone. ${by('Press <b>Enter</b> to chat.', 'Tap <b>Chat</b> to talk.')} To leave a world, stand in the door and punch yourself.` }) },
];

// ---------------- finding a good spot to point at ----------------
function spot(kind) {
  const px = Math.floor((me.x + 10) / TS), py = Math.floor((me.y + 15) / TS); let best = null, near = 99;
  const fits = (x, y) => {
    const i = y * W + x, f = world.fg[i]; if (kind === 'dig') return SG.isSolid(f) && ITEMS[f].hp < 9 && !world.fg[i - W] && !world.trees[i - W];
    return !f && !world.trees[i] && SG.isSolid(world.fg[i + W]) && !(me.x < x * TS + TS && me.x + 20 > x * TS && me.y < y * TS + TS && me.y + 30 > y * TS);
  };
  if (guide.mark?.kind === kind) { const [x, y] = [guide.mark.i % W, Math.floor(guide.mark.i / W)]; if (fits(x, y) && inRange(x, y)) return guide.mark.i; }     // don't jump about while it still works
  for (let y = Math.max(1, py - 2); y <= Math.min(H - 2, py + 3); y++) for (let x = Math.max(0, px - 4); x <= Math.min(W - 1, px + 4); x++) { const d = Math.abs(x - px - me.f * 1.5) + Math.abs(y - py) * 1.2; if (d < near && inRange(x, y) && fits(x, y)) { near = d; best = y * W + x; } }
  if (best !== null) guide.mark = { kind, i: best }; return best;
}
function nearDrop() { let best = null, near = 1e9; for (const d of Object.values(world.drops)) { const q = Math.hypot(d.x - me.x - 10, d.y - me.y - 15); if (q < near) { near = q; best = Math.floor(d.y / TS) * W + Math.floor(d.x / TS); } } return near < 400 ? best : null; }
let guideAt = null;
function drawGuideMark(now) {
  if (guideAt == null || guide.done) return; const x = guideAt % W * TS + 16, y = Math.floor(guideAt / W) * TS - 6 + Math.sin(now / 170) * 3.5;
  ctx.save(); ctx.strokeStyle = `rgba(255,214,110,${.65 + Math.sin(now / 170) * .3})`; ctx.lineWidth = 2; ctx.strokeRect(x - 15, Math.floor(guideAt / W) * TS + 1, 30, 30);
  ctx.beginPath(); ctx.moveTo(x, y); ctx.lineTo(x - 9, y - 11); ctx.lineTo(x - 3.6, y - 11); ctx.lineTo(x - 3.6, y - 21); ctx.lineTo(x + 3.6, y - 21); ctx.lineTo(x + 3.6, y - 11); ctx.lineTo(x + 9, y - 11); ctx.closePath(); ctx.fillStyle = '#e3b95c'; ctx.strokeStyle = '#2b1a0c'; ctx.lineWidth = 1.6; ctx.lineJoin = 'round'; ctx.fill(); ctx.stroke(); ctx.restore();
}

// ---------------- noticing what the player did ----------------
const watch = (name, before) => { const f = NET[name]; NET[name] = (m) => { if (guide.step !== null && world) before(m); f(m); }; };
const iJustUsed = (type) => performance.now() - me.punchT < 900 && ITEMS[selected]?.type === type;
let punchI = -1;
watch('punch', (m) => { if (m.name === myName) punchI = m.y * W + m.x; });
watch('hit', (m) => { if (!m.broke || m.i !== punchI) return; const t = world.trees[m.i]; if (!t) guide.base.broke = true; else if (ripe(t)) guide.base.harvest = true; });
watch('tile', (m) => {
  if (m.fg && !world.fg[m.i] && iJustUsed('block')) guide.base.placed = true;
  if (m.tree && !m.tree.from && !world.trees[m.i] && iJustUsed('seed')) { guide.base.planted = true; guide.tree = m.i; }
});
watch('spliced', (m) => { if (m.by === myName) guide.base.spliced = true; });
for (const k of ['drop_del', 'drop_upd']) watch(k, (m) => { if (m.by === myName) guide.base.got = true; });

// ---------------- running it ----------------
function guideHello(step) { guide.step = null; if (step == null || step < 0) return guideDraw(); if (step === 0) { show('tour'); $('#tourName').textContent = myName; return guideDraw(); } guideGo(step, false); }
function guideGo(step, save = true) {
  guide.step = step; guide.done = 0; guide.mark = null; guide.sig = ''; guide.base = { walk: me.walk }; if (step === 7 || step === 6) guide.base.harvest = false;
  if (save) send({ t: 'tut', step }); guideDraw();
}
function guideEnd(skipped) { guide.step = null; show('tour', false); send({ t: 'tut', step: -1 }); guideDraw(); toast(skipped ? 'Tutorial skipped. You can start it again from the Menu.' : 'Have fun out there.'); }
function guideNext() { if (guide.step === null) return; if (guide.step >= STEPS.length - 1) return guideEnd(false); guideGo(guide.step + 1); }
function glowOn(el) { for (const e of document.querySelectorAll('.glow')) if (e !== el) e.classList.remove('glow'); el?.classList.add('glow'); }
function guideDraw() {
  const on = guide.step !== null && !!myName && !isOpen('tour') && (world || isOpen('menuScreen')); show('guide', on); document.documentElement.classList.toggle('guided', on && !!world);
  guideAt = null; if (!on) return glowOn(null);
  let n = guide.step; if (!world && n > 0) n = 0;                      // back at the menu: send them into a world again
  const s = STEPS[n]; if (!guide.done && n === guide.step) { if (s.when()) { guide.done = performance.now(); SND.pick(); } else if (s.can && canBuild() && !s.can()) return guideNext(); }
  if (n !== guide.step && !guide.done) guide.mark = null;
  let v = guide.done ? { text: 'Nicely done.' } : s.build && !canBuild() ? { text: `This world belongs to <b>${esc(world.owner)}</b>, so you can't build here. Leave from the Menu and press <b>Surprise me</b> for a fresh one.`, glow: isOpen('more') ? '#exitBtn' : '#moreBtn' } : s.show();
  glowOn(v.glow && document.querySelector(v.glow)); if (v.mark != null) guideAt = v.mark;
  const sig = [n, v.text, !!guide.done].join('|'); if (sig === guide.sig) return; guide.sig = sig;
  $('#guide').classList.toggle('ok', !!guide.done); $('#gdTitle').textContent = s.title; $('#gdText').innerHTML = v.text; $('#gdCount').textContent = `${n + 1} of ${STEPS.length}`; $('#gdBar').style.width = (n + (guide.done ? 1 : 0)) / STEPS.length * 100 + '%';
  show('gdSkip', !s.last); show('gdNext', n === guide.step && n > 0); $('#gdNext').textContent = s.last ? 'Start playing' : 'Next'; $('#gdNext').classList.toggle('go', !!s.last);
}
setInterval(() => { if (guide.step === null) return; if (guide.done && performance.now() - guide.done > 900) return guideNext(); guideDraw(); }, 120);
$('#gdSkip').onclick = $('#tourNo').onclick = () => guideEnd(true); $('#gdNext').onclick = guideNext; $('#tourYes').onclick = () => { show('tour', false); guideGo(0); };
$('#guideBtn').onclick = () => { closeModals(); guideGo(1); };
