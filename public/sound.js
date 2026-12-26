// Small synthesised sound set: filtered noise for impacts, plucked tones for pickups. No files to load.
const SND = (() => {
  let ac = null, out = null, buf = null, muted = false; try { muted = localStorage.getItem('sg_mute') === '1'; } catch {}
  const start = () => { if (ac) { if (ac.state === 'suspended') ac.resume(); return; } const A = window.AudioContext || window.webkitAudioContext; if (!A) return; ac = new A(); out = ac.createGain(); out.gain.value = muted ? 0 : .5; out.connect(ac.destination); buf = ac.createBuffer(1, ac.sampleRate, ac.sampleRate); const d = buf.getChannelData(0); for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1; };
  for (const ev of ['pointerdown', 'pointerup', 'click', 'keydown']) addEventListener(ev, start);   // iOS only unlocks audio on release
  const hit = (freq, q, dur, vol, type = 'bandpass', delay = 0) => { if (!ac || muted) return; const t = ac.currentTime + delay, s = ac.createBufferSource(), f = ac.createBiquadFilter(), g = ac.createGain(); s.buffer = buf; f.type = type; f.frequency.setValueAtTime(freq * (.92 + Math.random() * .16), t); f.Q.value = q; g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.0008, t + dur); s.connect(f).connect(g).connect(out); s.start(t, Math.random() * .6, dur + .05); };
  const tone = (f0, f1, dur, vol, type = 'sine', delay = 0) => { if (!ac || muted) return; const t = ac.currentTime + delay, o = ac.createOscillator(), g = ac.createGain(); o.type = type; o.frequency.setValueAtTime(f0, t); o.frequency.exponentialRampToValueAtTime(f1, t + dur); g.gain.setValueAtTime(vol, t); g.gain.exponentialRampToValueAtTime(.0008, t + dur); o.connect(g).connect(out); o.start(t); o.stop(t + dur + .02); };
  const MAT = { soil: [420, .8, .09, .55], stone: [1500, 2.2, .07, .4], wood: [720, 3.2, .08, .6], glass: [4200, 5, .12, .3], metal: [2600, 9, .16, .32], leaf: [3000, .7, .1, .2], sand: [2200, .5, .1, .28] };
  const mat = (id) => ({ 2: 'stone', 19: 'stone', 9: 'stone', 18: 'stone', 16: 'glass', 4: 'stone', 6: 'wood', 14: 'wood', 8: 'wood', 21: 'wood', 7: 'glass', 12: 'glass', 17: 'glass', 13: 'metal', 15: 'metal', 50: 'metal', 51: 'metal', 25: 'metal', 10: 'sand', 28: 'sand', 29: 'leaf', 26: 'leaf', 27: 'leaf', 24: 'wood', 20: 'stone', 22: 'stone', 23: 'stone' }[id] || 'soil');
  return {
    hit(id) { const [f, q, d, v] = MAT[mat(id)]; hit(f, q, d, v); if (mat(id) !== 'leaf' && mat(id) !== 'sand') tone(f * .16, f * .09, .06, v * .5); },
    smash(id) { const [f, q, d, v] = MAT[mat(id)]; for (let i = 0; i < 4; i++) hit(f * (1 - i * .14), q, d * 1.6, v * .7, 'bandpass', i * .035); tone(130, 55, .13, .32); },
    place(id) { const [f, q, d, v] = MAT[mat(id)]; hit(f * .7, q, d * .8, v * .8); tone(190, 120, .06, .22); },
    swing() { hit(900, .6, .07, .07); }, step() { hit(330, .7, .05, .1); }, jump() { tone(170, 300, .09, .09, 'triangle'); hit(700, .5, .06, .05); }, land() { hit(240, .7, .08, .28, 'lowpass'); },
    pick() { tone(520, 780, .07, .12, 'triangle'); }, gem() { tone(1250, 1260, .16, .08, 'triangle'); tone(1870, 1880, .2, .05, 'sine', .04); },
    coin() { tone(980, 985, .1, .09, 'triangle'); tone(1470, 1475, .22, .08, 'triangle', .07); }, rustle() { for (let i = 0; i < 5; i++) hit(2600 + i * 300, .8, .09, .13, 'bandpass', i * .04); },
    graft() { [392, 494, 587, 784].forEach((f, i) => tone(f, f, .3, .08, 'triangle', i * .09)); }, level() { [330, 415, 494, 659, 830].forEach((f, i) => tone(f, f, .34, .08, 'triangle', i * .08)); },
    hurt() { tone(300, 110, .2, .2, 'sawtooth'); hit(2400, .5, .3, .2); }, die() { tone(280, 60, .6, .2, 'sawtooth'); }, click() { hit(1700, 3, .03, .12); },
    get muted() { return muted; }, toggle() { muted = !muted; try { localStorage.setItem('sg_mute', muted ? '1' : '0'); } catch {} if (out) out.gain.value = muted ? 0 : .5; return muted; },
  };
})();
