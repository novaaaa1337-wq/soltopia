// Panels: backpack, market, almanac, store, trade, profiles, chat.
// ======================= ICONS =======================
const GLYPH = {
  market: 'M3 9l1.6-5h14.8L21 9v1.4a2.6 2.6 0 0 1-1.5 2.3V20h-15v-7.3A2.6 2.6 0 0 1 3 10.4zm4 4.2V18h4.2v-4.8zm6.4 0v3h3.2v-3zM8.8 5.6L8 9h3V5.6zm4.2 0V9h3l-.8-3.4z',
  almanac: 'M5 3h6.4c.4 0 .6.3.6.3s.2-.3.6-.3H19c1 0 1.6.6 1.6 1.6V18c0 1-.6 1.5-1.6 1.5h-5.2L12 21l-1.8-1.5H5c-1 0-1.6-.5-1.6-1.5V4.600C3.400 3.600 4 3 5 3zm7 4.200c-2.600-.4-4.300 1-4.200 3.700 2 .2 3.200-.4 3.600-1.500v6.200h1.200v-4.400c.5 1 1.600 1.500 3.300 1.300 0-2.400-1.400-3.600-3.900-3.200z',
  store: 'M8 7V6a4 4 0 0 1 8 0v1h3.400l1.200 13.400H3.400L4.600 7zm1.800 0h4.400V6a2.200 2.200 0 0 0-4.400 0zM8 9.400v2.200h1.800V9.400zm6.200 0v2.200H16V9.400z',
  friends: 'M8.500 4a3.700 3.700 0 1 1 0 7.400 3.700 3.700 0 0 1 0-7.400zM1.500 19.500c0-4 3-6.600 7-6.600s7 2.600 7 6.600zM16.200 5.200a3.100 3.100 0 1 1-1 6c1.300-1.700 1.500-4 .4-5.900zM17.300 19.500c0-2.700-.9-4.900-2.500-6.400 4.200-.9 7.700 1.800 7.700 6.400z',
  more: 'M4 5.500h16v2.800H4zm0 5.100h16v2.800H4zm0 5.100h16v2.800H4z', chev: 'M12 6l8 9.500-2.300 2L12 10.700 6.300 17.500 4 15.500z', left: 'M16 3.500v17L5 12z', right: 'M8 3.500v17L19 12z',
  use: 'M13.500 2.500l8 8-3 3-2-2L6.300 21.700a1.700 1.700 0 0 1-2.400 0l-1.600-1.600a1.700 1.700 0 0 1 0-2.400L12.500 7.500l-2-2z',
  chat: 'M4 4.500h16v11.500h-8.500L6.500 20v-4H4z', x: 'M6.200 4.400L12 10.200l5.800-5.800 1.800 1.800L13.800 12l5.800 5.800-1.800 1.800L12 13.800l-5.800 5.800-1.800-1.800L10.200 12 4.400 6.200z',
};
const glyph = (n) => `<svg viewBox="0 0 24 24" aria-hidden="true"><path fill="currentColor" fill-rule="evenodd" d="${GLYPH[n]}"/></svg>`;
document.querySelectorAll('[data-ic]').forEach((e) => (e.innerHTML = glyph(e.dataset.ic)));
const iconURLs = {};
function iconURL(id) { if (iconURLs[id]) return iconURLs[id]; const c = canvas(96), g = c.getContext('2d'); g.imageSmoothingQuality = 'high'; if (id === 'gem') drawGem(g, 48, 45, 92, 1, 1); else if (id === 'bag') drawBag(g, 4, 6, 88); else drawIcon(g, +id, 4, 4, 88); return (iconURLs[id] = c.toDataURL()); }
const img = (id) => `<img src="${iconURL(id)}" alt="">`;
document.querySelectorAll('[data-item]').forEach((e) => (e.src = iconURL(e.dataset.item)));
texturesIn.then(() => { const c = canvas(128), g = c.getContext('2d'); g.drawImage(matImg(6), 0, 0, 256, 256, 0, 0, 128, 128); g.fillStyle = 'rgba(46,24,12,.42)'; g.fillRect(0, 0, 128, 128); document.documentElement.style.setProperty('--timber', `url(${c.toDataURL()})`); });

// ======================= SCREENS =======================
const isOpen = (id) => !$('#' + id).classList.contains('hidden');
const show = (id, on = true) => $('#' + id).classList.toggle('hidden', !on);
function closeModal(m) { if (m.id === 'trade') return; if (m.id === 'market' && isOpen('market')) send({ t: 'market_close' }); m.classList.add('hidden'); }
function closeModals() { document.querySelectorAll('.modal').forEach(closeModal); show('more', false); if (/BUTTON/.test(document.activeElement?.tagName)) document.activeElement.blur(); }
// The page stays plain until the first screen is complete: which one it is, and which wallets are installed.
let firstScreen = null, walletsIn = false;
function reveal() { if (firstScreen && (walletsIn || firstScreen !== 'login')) document.documentElement.classList.remove('booting'); }
function showScreen(which) {
  firstScreen = which; reveal();
  show('loginScreen', which === 'login'); show('nameScreen', which === 'name'); show('menuScreen', which === 'menu');
  for (const id of ['hud', 'inv', 'chat', 'touch']) show(id, which === 'game');
  if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur();
  closeModals(); if (which !== 'game') { world = null; hover = null; hideTip(); show('trade', false); show('invite', false); show('found', false); }
}
document.querySelectorAll('[data-close]').forEach((b) => (b.onclick = () => closeModal(b.closest('.modal'))));
document.querySelectorAll('.modal').forEach((m) => m.addEventListener('pointerdown', (e) => { if (e.target === m) closeModal(m); }));
document.addEventListener('click', (e) => { if (e.target.closest('.btn,.tools button,.tabs button,.slot,.invtoggle')) SND.click(); if (!e.target.closest('.tools')) show('more', false); });
function toast(text) { const box = $('#toasts'); if (box.lastChild?.textContent === text) box.lastChild.remove(); const t = document.createElement('div'); t.className = 'toast'; t.textContent = text; box.appendChild(t); while (box.children.length > 4) box.firstChild.remove(); setTimeout(() => t.remove(), 3600); }
function showTip(e, html) { const t = $('#tip'); t.innerHTML = html; t.style.display = 'block'; t.style.left = Math.min(innerWidth - t.offsetWidth - 8, e.clientX + 16) + 'px'; t.style.top = Math.min(innerHeight - t.offsetHeight - 8, e.clientY + 18) + 'px'; }
function hideTip() { $('#tip').style.display = 'none'; }
function fmtTime(ms) { const s = Math.ceil(ms / 1000); return s >= 60 ? `${Math.floor(s / 60)}m${s % 60 ? ` ${s % 60}s` : ''}` : `${s}s`; }
function ago(t) { const m = Math.max(0, Math.floor((sNow() - t) / 60000)); return m < 1 ? 'just now' : m < 60 ? `${m} min ago` : m < 1440 ? `${Math.floor(m / 60)} h ago` : `${Math.floor(m / 1440)} d ago`; }
function updateWorldName() { $('#worldName').innerHTML = esc(world.name) + (world.owner ? `<small>${world.owner === myName ? 'yours' : esc(world.owner) + "'s"}</small>` : ''); }
const lockCount = () => (inv[SLOCK] || 0) + (inv[DSLOCK] || 0) * 100;
const purseHTML = () => `${img(SLOCK)}${lockCount().toLocaleString()}`;

$('#moreBtn').onclick = () => show('more', !isOpen('more'));
const soundLabel = () => ($('#soundBtn').textContent = SND.muted ? 'Sound is off' : 'Sound is on'); soundLabel();
$('#soundBtn').onclick = () => { SND.toggle(); soundLabel(); };
$('#respawnBtn').onclick = () => { closeModals(); die(); };
show('fullBtn', !!document.fullscreenEnabled); $('#fullBtn').onclick = () => { show('more', false); if (document.fullscreenElement) document.exitFullscreen(); else document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {}); };
document.addEventListener('fullscreenchange', () => ($('#fullBtn').textContent = document.fullscreenElement ? 'Leave full screen' : 'Full screen'));
function leaveWorld() { if (tradeSt) send({ t: 'trade_cancel' }); send({ t: 'leave' }); }
$('#exitBtn').onclick = leaveWorld;

// The coin's contract address, on the sign-in screen and the worlds menu.
document.querySelectorAll('[data-ca]').forEach((b) => { b.onclick = async () => {
  const code = b.previousElementSibling;
  try { await navigator.clipboard.writeText(code.textContent); b.textContent = 'Copied'; } catch { getSelection().selectAllChildren(code); b.textContent = 'Selected'; }
  setTimeout(() => { b.textContent = 'Copy'; }, 1800);
}; });

// ======================= CHAT =======================
function addChat(html, cls) {
  const log = $('#chatlog'), atBottom = log.scrollHeight - log.scrollTop - log.clientHeight < 40, d = document.createElement('div'); d.innerHTML = html; if (cls) d.className = cls;
  log.appendChild(d); while (log.children.length > 100) log.firstChild.remove(); if (atBottom) log.scrollTop = log.scrollHeight;
}
const NAME_COLS = ['#a9d0de', '#b9d38a', '#e6bf7d', '#e2a3a0', '#c3b1e0', '#dfa878', '#9fd2ba'];
const nameColor = (n) => (n === myName ? '#f3dca0' : NAME_COLS[strHash(n) % NAME_COLS.length]);
const HELP = ['/msg name text sends a private message', '/r text answers the last one', '/me does something', '/who lists who is here', '/wave /dance /cheer /cry /laugh', '/friend name sends a friend request', '/respawn respawns you at the door', 'To leave, stand in the door and punch yourself', '/clear empties this log', 'In a world you own: /kick name, /ban name minutes, /unban name (or all), /bans'];
function sendChat() {
  const i = $('#chatin'), t = i.value.trim(); i.value = ''; if (!t) return; const cmd = t.split(' ')[0].toLowerCase();
  if (cmd === '/help' || cmd === '/?') return HELP.forEach(sysChat); if (cmd === '/clear') { $('#chatlog').innerHTML = ''; return; } if (cmd === '/respawn') return die();
  send({ t: 'chat', text: t });
}
function sysChat(text) { addChat(esc(text), 'sys'); }
function openChat() { $('#chat').classList.add('typing'); $('#chat').classList.remove('min'); $('#chatMin').textContent = 'Hide'; $('#chatin').focus(); for (const k in keys) keys[k] = false; }
function closeChat() { $('#chatin').blur(); }
$('#chatSend').onmousedown = (e) => e.preventDefault();   // keep the field focused until the tap completes
$('#chatSend').onclick = () => { sendChat(); closeChat(); };
$('#chatMin').onclick = () => { const m = $('#chat').classList.toggle('min'); $('#chatMin').textContent = m ? 'Show' : 'Hide'; };
$('#chatTouch').onclick = openChat; $('#chatin').addEventListener('blur', () => $('#chat').classList.remove('typing'));

// ======================= BACKPACK =======================
const ORDER = { fist: 0, wrench: 0, block: 1, platform: 1, spikes: 1, deco: 2, bg: 3, seed: 4, lock: 5, wear: 6 };
let invOpen = false, layout = [], dragFrom = null, moving = null;   // moving: slot picked up with the Move button (touch)
const quickCount = () => (!isTouch() ? 10 : innerWidth < innerHeight ? 6 : clamp(Math.floor((innerWidth - 390) / 44), 4, 10));
const bagCols = () => (!isTouch() ? 10 : clamp(Math.floor((Math.min(620, innerWidth - 16) - 66) / 48), 5, 11));   // the open backpack has the full width
addEventListener('resize', () => { if (world) renderInv(); });
// The player's saved slot order (with gaps); new items take the first free slot.
function buildLayout() {
  const owned = Object.keys(inv).map(Number).filter((id) => inv[id] > 0 && ITEMS[id]), lay = new Array(Math.max(slots, owned.length)).fill(null), placed = new Set();
  layout.forEach((id, k) => { if (k < lay.length && id != null && inv[id] > 0 && !placed.has(id)) { lay[k] = id; placed.add(id); } });
  for (const id of owned.filter((id) => !placed.has(id)).sort((a, b) => ORDER[ITEMS[a].type] - ORDER[ITEMS[b].type] || a - b)) { const k = lay.indexOf(null); if (k < 0) lay.push(id); else lay[k] = id; }
  return lay;
}
const invCells = () => [0, WRENCH, ...buildLayout()];
const invIds = () => invCells().filter((id) => id != null);
function moveSlot(from, to) { const lay = buildLayout(); if (from === to || from < 0 || to < 0 || from >= lay.length || to >= lay.length) return; [lay[from], lay[to]] = [lay[to], lay[from]]; layout = lay; send({ t: 'layout', layout: lay }); renderInv(); }
function selectItem(id) { selected = id; if (ITEMS[id]?.slot === 'hand' && worn.hand !== id) send({ t: 'wear', id }); refreshHUD(); }   // holding a tool equips it
function toggleInv() { invOpen = !invOpen; moving = null; renderInv(); }
function slotEl(id, count, o = {}) {
  const d = document.createElement('button'); d.type = 'button'; d.tabIndex = -1; d.className = 'slot' + (o.sel ? ' sel' : '') + (o.worn ? ' worn' : ''); d.title = ITEMS[id].name;
  d.innerHTML = img(id) + (count > 1 ? `<b>${count}</b>` : '') + (o.key ? `<i>${o.key}</i>` : ''); return d;
}
function itemDesc(it) {
  if (it.type === 'seed') return `Grows into ${ITEMS[it.of].name} in ${fmtTime(SG.growMs(it.of))}. Plant it on a growing tree to splice.`;
  const d = { bg: 'A wall. Goes behind everything else.', block: `Breaks in ${it.hp} hits.`, platform: 'Jump up through it. Hold S to drop down.', wear: isTouch() ? '' : 'Double-click to wear.' }[it.type] || ''; return [it.desc, it.type === 'wear' || !it.desc ? d : ''].filter(Boolean).join(' ');
}
function refreshHUD() {
  $('#gems').textContent = gems.toLocaleString(); $('#slock').textContent = lockCount().toLocaleString();
  $('#lvlNum').textContent = level; $('#lvlBar').style.width = Math.min(100, xp / xpNeed * 100) + '%'; show('purseDot', proceeds > 0);
  if (!invIds().includes(selected)) selected = 0; renderInv();
}
function renderInv() {
  const g = $('#invGrid'), all = invCells(), used = invIds().length - 2, top = g.scrollTop, cols = invOpen ? bagCols() : quickCount(); g.innerHTML = ''; $('#inv').style.setProperty('--cols', cols);
  for (let k = 0; k < (invOpen ? all.length : cols); k++) {
    const id = all[k], n = k - 2; let s;
    if (id == null) { s = document.createElement('div'); s.className = 'slot empty'; }
    else { s = slotEl(id, inv[id], { sel: id === selected, worn: Object.values(worn).includes(id), key: k < 9 && !isTouch() ? k + 1 : '' }); s.onclick = () => selectItem(id); s.ondblclick = () => { if (ITEMS[id].type === 'wear') send({ t: 'wear', id }); }; }
    if (moving != null && n >= 0) { s.classList.add('dropto'); if (n === moving) s.classList.add('dragging'); s.onclick = () => { const from = moving; moving = null; if (n === from) renderInv(); else moveSlot(from, n); }; g.appendChild(s); continue; }
    if (n >= 0) {
      if (id != null) { s.draggable = true; s.ondragstart = (e) => { dragFrom = n; s.classList.add('dragging'); e.dataTransfer.effectAllowed = 'move'; e.dataTransfer.setData('text/plain', String(n)); }; s.ondragend = () => { dragFrom = null; s.classList.remove('dragging'); }; }
      s.ondragover = (e) => { if (dragFrom != null) { e.preventDefault(); s.classList.add('dropto'); } }; s.ondragleave = () => s.classList.remove('dropto'); s.ondrop = (e) => { e.preventDefault(); s.classList.remove('dropto'); if (dragFrom != null) moveSlot(dragFrom, n); dragFrom = null; };
    }
    g.appendChild(s);
  }
  g.scrollTop = top; $('#inv').classList.toggle('open', invOpen); show('invFoot', invOpen);
  $('#slotCount').textContent = `${used} of ${slots} slots in use`; $('#upgradeBtn').innerHTML = `10 more slots for ${upCost} ${img(SLOCK)}`;
  const box = $('#invInfo'), id = selected; if (!invOpen || !id || id === WRENCH || !inv[id]) return box.classList.add('hidden');
  const it = ITEMS[id], on = Object.values(worn).includes(id); box.classList.remove('hidden');
  box.innerHTML = `${img(id)}<div class="grow"><b>${esc(it.name)}</b><small>${esc(itemDesc(it))}</small></div>${it.type === 'wear' ? `<button class="btn go small" id="iWear">${on ? 'Take off' : 'Wear'}</button>` : ''}${it.type === 'lock' ? '' : '<button class="btn small" id="iSell">Sell</button>'}${isTouch() ? `<button class="btn small" id="iMove">${moving != null ? 'Tap a slot' : 'Move'}</button>` : ''}<button class="btn small" id="iDrop">Drop</button><button class="btn small" id="iTrash">Trash</button>`;
  if ($('#iWear')) $('#iWear').onclick = () => send({ t: 'wear', id }); if ($('#iSell')) $('#iSell').onclick = () => openMarket('sell', id);
  if ($('#iMove')) $('#iMove').onclick = () => { moving = moving != null ? null : buildLayout().indexOf(id); renderInv(); };
  $('#iDrop').onclick = () => askCount(`Drop ${it.name}`, 'Anyone nearby can pick them up.', inv[id], (n) => send({ t: 'drop', id, n }));
  $('#iTrash').onclick = () => askCount(`Trash ${it.name}`, "This can't be undone.", inv[id], (n) => send({ t: 'trash', id, n }), true);
}
function askCount(title, text, max, cb, danger) {
  $('#cmTitle').textContent = title; $('#cmText').textContent = text; const n = $('#cmN'), ok = $('#cmOk'); n.max = max; n.value = danger ? 1 : max; ok.className = 'btn ' + (danger ? 'bad' : 'go'); ok.textContent = danger ? 'Trash' : 'Drop';
  ok.onclick = () => { show('countModal', false); cb(clamp(Math.floor(+n.value || 1), 1, max)); }; n.onkeydown = (e) => { if (e.key === 'Enter') ok.click(); }; show('countModal'); if (!isTouch()) { n.focus(); n.select(); }
}
$('#invToggle').onclick = toggleInv; $('#upgradeBtn').onclick = () => send({ t: 'buy', key: 'bpupgrade' });

// ======================= MARKET =======================
let market = null, proceeds = 0, mkTab = 'browse', mkPick = null, mkSure = null;
function openMarket(tab, id) { closeModals(); if (tab) mkTab = tab; if (id) pickSale(id); show('market'); send({ t: 'market_open' }); renderMarket(); }
$('#marketBtn').onclick = () => openMarket('browse');
$('#mkTabs').onclick = (e) => { const t = e.target.dataset.tab; if (t) { mkTab = t; mkSure = null; renderMarket(); } };
for (const id of ['mkSearch', 'mkType', 'mkSort']) $('#' + id).oninput = () => renderMarket();
const each = (l) => l.price / l.n, fmtEach = (v) => (v >= 10 ? Math.round(v).toLocaleString() : +v.toFixed(2)) + ' each';
const kind = (it) => (it.type === 'platform' || it.type === 'spikes' ? 'block' : it.type);
function saleRow(l, mine) {
  const it = ITEMS[l.item], d = document.createElement('div'); d.className = 'item';
  d.innerHTML = `${img(l.item)}<div><b>${esc(it.name)}${l.n > 1 ? ' × ' + l.n : ''}</b><small>${mine ? 'Listed ' + ago(l.at) : 'from ' + esc(l.seller)}${l.n > 1 ? ', ' + fmtEach(each(l)) : ''}</small></div><span class="price">${l.price.toLocaleString()}${img(SLOCK)}</span>`;
  const b = document.createElement('button'); b.className = 'btn';
  if (mine) { b.textContent = 'Take back'; b.onclick = () => send({ t: 'market_cancel', lid: l.lid }); }
  else if (l.seller === myName) { b.textContent = 'Yours'; b.disabled = true; }
  else { const sure = mkSure === l.lid; b.textContent = sure ? 'Confirm' : 'Buy'; if (sure) b.classList.add('go'); b.disabled = lockCount() < l.price; b.onclick = () => { if (sure) { mkSure = null; send({ t: 'market_buy', lid: l.lid, price: l.price }); SND.coin(); } else mkSure = l.lid; renderMarket(); }; }
  d.appendChild(b); return d;
}
function renderMarket() {
  if (!isOpen('market')) return;
  $('#mkPurse').innerHTML = purseHTML(); for (const b of $('#mkTabs').children) b.classList.toggle('on', b.dataset.tab === mkTab);
  document.querySelectorAll('#market section').forEach((s) => s.classList.toggle('hidden', s.dataset.pane !== mkTab));
  show('mkOwed', proceeds > 0); $('#mkOwed span').textContent = `Your sales have made ${proceeds.toLocaleString()} lock${proceeds === 1 ? '' : 's'}.`;
  const list = market ? [...market.list.values()] : [], fill = (el, rows, empty) => { const top = el.scrollTop; el.innerHTML = ''; if (!rows.length) el.innerHTML = `<p>${empty}</p>`; else el.append(...rows); el.scrollTop = top; };
  const own = list.filter((l) => l.seller === myName).sort((a, b) => b.at - a.at); $('#mkTabs').children[2].textContent = own.length ? `Your listings (${own.length})` : 'Your listings';
  if (mkTab === 'browse') {
    const q = $('#mkSearch').value.trim().toLowerCase(), k = $('#mkType').value, by = { new: (a, b) => b.at - a.at, each: (a, b) => each(a) - each(b), low: (a, b) => a.price - b.price, high: (a, b) => b.price - a.price }[$('#mkSort').value];
    const hits = list.filter((l) => ITEMS[l.item] && (!k || kind(ITEMS[l.item]) === k) && (!q || ITEMS[l.item].name.toLowerCase().includes(q) || l.seller.toLowerCase().includes(q))).sort(by);
    fill($('#mkList'), hits.slice(0, 200).map((l) => saleRow(l)), !market ? 'Opening the stalls…' : list.length ? 'Nothing matches that.' : 'The stalls are empty. Be the first to sell something.');
  }
  if (mkTab === 'mine') fill($('#mkMine'), own.map((l) => saleRow(l, true)), "You aren't selling anything.");
  if (mkTab === 'sell') {
    const g = $('#mkInv'), ids = invIds().slice(2).filter((id) => ITEMS[id].type !== 'lock'); g.innerHTML = ids.length ? '' : '<p class="dim" style="grid-column:1/-1">Your backpack is empty.</p>'; if (mkPick && !inv[mkPick]) mkPick = null;
    for (const id of ids) { const s = slotEl(id, inv[id], { sel: id === mkPick }); s.onclick = () => { pickSale(id); renderMarket(); }; g.appendChild(s); }
    show('mkForm', !!mkPick);
    if (mkPick) {
      const same = list.filter((l) => l.item === mkPick), sold = (market?.sales || []).filter((s) => s.item === mkPick).slice(-5); $('#mkIcon').src = iconURL(mkPick); $('#mkName').textContent = `${ITEMS[mkPick].name}, you have ${inv[mkPick]}`; $('#mkN').max = inv[mkPick];
      $('#mkHint').textContent = [same.length ? `Cheapest right now: ${fmtEach(Math.min(...same.map(each)))}.` : 'Nobody else is selling these.', sold.length ? `Lately sold for ${fmtEach(sold.reduce((a, s) => a + s.price / s.n, 0) / sold.length)}.` : ''].join(' ');
    }
  }
}
function pickSale(id) { mkPick = id; $('#mkN').value = inv[id] || 1; $('#mkP').value = 1; }
$('#mkGo').onclick = () => { if (!mkPick) return; send({ t: 'market_list', id: mkPick, n: +$('#mkN').value, price: +$('#mkP').value }); mkPick = null; mkTab = 'mine'; renderMarket(); };
$('#mkCollect').onclick = () => { send({ t: 'market_collect' }); SND.coin(); };

// ======================= ALMANAC =======================
function openAlmanac() { closeModals(); show('almanac'); renderAlmanac(); }
$('#almanacBtn').onclick = openAlmanac;
function renderAlmanac() {
  if (!$('#alDemo').firstChild) {
    const c = canvas(452, 176), g = c.getContext('2d'); const T = (s, f, st, x) => g.drawImage(treeImg(s, f, st, 1), x, 22); T(1, null, 1, 0); T(10, [1, 2], 3, 320); drawSeed(g, 1002, 138, 74, 66); g.fillStyle = '#b09c80'; g.font = "900 46px 'Londrina Solid'"; g.fillText('+', 110, 122); g.fillText('=', 262, 122); $('#alDemo').appendChild(c);
  }
  const all = Object.keys(ITEMS).map(Number).filter((id) => ITEMS[id].rarity).sort((a, b) => ITEMS[a].rarity - ITEMS[b].rarity), hyb = SG.RECIPES, got = hyb.filter(([a, b]) => recipes.has(SG.recipeKey(a, b))).length;
  $('#alCount').textContent = `${got} of ${hyb.length} hybrids found`;
  const known = (id) => { const p = SG.parentsOf(id); return !p || recipes.has(SG.recipeKey(p[0], p[1])); };
  $('#alList').innerHTML = all.map((id) => {
    const p = SG.parentsOf(id), k = known(id), it = ITEMS[id]; let how = 'Grows wild';
    if (p) { const seen = known(p[0]) ? p[0] : known(p[1]) ? p[1] : null; how = k ? `${esc(ITEMS[p[0]].name)} + ${esc(ITEMS[p[1]].name)}` : seen != null ? `${esc(ITEMS[seen].name)} + something` : 'No leads yet'; }
    return `<div class="leaf${k ? '' : ' no'}">${img(id)}<div><b>${k ? esc(it.name) : 'Undiscovered'}</b><small>${how}</small><small>${k ? 'Ready in ' + fmtTime(SG.growMs(id)) : ''}</small></div></div>`;
  }).join('');
}
let foundT = 0;
function discovery(m) { $('#found').innerHTML = `${img(m.res)}<h2>${esc(ITEMS[m.res].name)}</h2><p>${esc(ITEMS[m.from[0]].name)} + ${esc(ITEMS[m.from[1]].name)}. It's in your almanac now.</p>`; show('found'); clearTimeout(foundT); foundT = setTimeout(() => show('found', false), 4200); }

// ======================= STORE =======================
function renderStore() {
  $('#storeGems').innerHTML = `${img('gem')}${gems.toLocaleString()} &nbsp; ${purseHTML()}`;
  const card = (id, name, note, price, unit, key, ok) => `<div class="good">${img(id)}<div><b>${esc(name)}</b><small>${esc(note)}</small></div><button class="btn${ok ? ' go' : ''}" data-buy="${key}"${ok ? '' : ' disabled'}>${price.toLocaleString()}${img(unit)}</button></div>`;
  const of = (s) => card(s.wear || s.icon || Object.keys(s.give)[0], s.name, s.wear ? ITEMS[s.wear].desc || (inv[s.wear] ? 'You have one' : '') : '', s.price.gems || s.price.slock, s.price.gems ? 'gem' : SLOCK, s.key, s.price.gems ? gems >= s.price.gems : lockCount() >= s.price.slock);
  const sec = (t, f, extra = '') => `<h3>${t}</h3><div class="goods">${extra}${SG.STORE.filter(f).map(of).join('')}</div>`, top = $('#store .box').scrollTop;
  $('#storeItems').innerHTML = sec('Paid for with gems', (s) => s.price.gems) + sec('Supplies', (s) => s.price.slock && !s.wear, card('bag', '10 more backpack slots', `You have ${slots}`, upCost, SLOCK, 'bpupgrade', lockCount() >= upCost)) + sec('Clothing and tools', (s) => s.wear); $('#store .box').scrollTop = top;
}
$('#storeItems').onclick = (e) => { const b = e.target.closest('[data-buy]'); if (b) { send({ t: 'buy', key: b.dataset.buy }); SND.coin(); } };
$('#storeBtn').onclick = () => { closeModals(); renderStore(); show('store'); };
document.querySelectorAll('[data-convert]').forEach((b) => (b.onclick = () => send({ t: 'convert', dir: b.dataset.convert })));

// ======================= PLAYERS AND TRADE =======================
let popPlayer = null, tradeSt = null, trPick = null;
const RANKS = [[1, 'Newcomer'], [5, 'Settler'], [10, 'Prospector'], [20, 'Builder'], [35, 'Homesteader'], [50, 'Master Builder'], [75, 'World Shaper'], [100, 'Legend']];
const rankOf = (l) => RANKS.filter(([n]) => l >= n).pop()[1];
// Badges come in three grades, earned at these counts.
const BADGES = [['broken', 'Digger', 'blocks broken', 250, [100, 2500, 25000]], ['harvested', 'Farmer', 'trees harvested', 5, [25, 500, 5000]], ['spliced', 'Grafter', 'trees spliced', 1001, [5, 100, 1000]], ['trades', 'Trader', 'trades', 50, [1, 25, 250]], ['sold', 'Merchant', 'market sales', 200, [1, 50, 500]], ['worlds', 'Landowner', 'worlds owned', 8, [1, 3, 10]]];
const span = (ms) => { const m = Math.floor(ms / 60000); return m < 60 ? `${m} min` : m < 1440 ? `${Math.floor(m / 60)} h ${m % 60} min` : `${Math.floor(m / 1440)} d ${Math.floor(m % 1440 / 60)} h`; };
let popP = null, banArmed = 0;
function openPlayer(p) {
  popPlayer = p.name; popP = { name: p.name, worn: p.worn || {} }; $('#ppName').textContent = p.name; $('#ppRank').textContent = p.level ? rankOf(p.level) : ''; $('#ppStatus').textContent = ''; $('#ppInfo').innerHTML = ''; $('#ppMore').innerHTML = '';
  const mine = p.name === myName, here = !!others[p.name], owner = world?.owner === myName;
  show('ppTrade', !mine && here); show('ppMsg', !mine); show('ppKick', !mine && here && owner); show('ppBan', !mine && owner); banArmed = 0; $('#ppBan').textContent = 'Ban for an hour';
  show('ppFriend', false); send({ t: 'info', name: p.name }); drawPortrait(performance.now()); show('ppop');
}
// The portrait is alive: it breathes, blinks and waves hello.
let popAt = 0;
function drawPortrait(now) {
  if (!popP) return; const c = $('#ppAvatar').getContext('2d'), g = c.createLinearGradient(0, 0, 0, 210); g.addColorStop(0, '#4b8bbb'); g.addColorStop(1, '#d6e3d3'); c.fillStyle = g; c.fillRect(0, 0, 260, 280);
  for (const [x, y, r] of [[40, 214, 60], [130, 220, 84], [225, 212, 62]]) { c.fillStyle = '#6f8f6d'; c.beginPath(); c.arc(x, y + 24, r, 0, 7); c.fill(); }
  c.drawImage(matImg(1), 0, 0, 256, 128, 0, 232, 260, 60); for (let k = 0; k < 5; k++) c.drawImage(turf(k % 4), k * 60 - 8, 218, 64, 96);
  drawAvatar(c, { ...popP, x: 0, y: 0, vx: 0, g: true, f: 1, fs: 1, seed: 0, emote: { e: 'wave', t: popAt } }, now, { at: [126, 234], scale: 3.7 });
}
setInterval(() => { if (isOpen('ppop') && !document.hidden) drawPortrait(performance.now()); }, 33);
function renderInfo(m) {
  if (m.name !== popPlayer) return; const s = { ...m.stats, worlds: m.owns.length }, n = (v) => (v || 0).toLocaleString(), mine = m.name === myName; popP.worn = m.worn || {}; popAt = performance.now();
  $('#ppRank').textContent = rankOf(m.level); const st = $('#ppStatus'); st.className = m.online ? 'on' : ''; st.textContent = m.online ? (m.world ? (m.world === world?.name ? 'Here with you' : `In world ${m.world}`) : m.hidden ? 'Online, world hidden' : 'Online, choosing a world') : m.seen ? `Last seen ${ago(m.seen)}` : 'Offline'; if (mine) st.textContent = 'This is you';
  friendButton(m.rel);
  const tile = (v, t) => `<div><b>${v}</b><small>${t}</small></div>`;
  $('#ppInfo').innerHTML = `<div class="lv"><b>Level ${m.level}</b><small>${m.level >= 125 ? 'Top level' : `${n(m.xp)} of ${n(m.need)} XP`}</small></div><div class="bar"><i style="width:${m.level >= 125 ? 100 : Math.min(100, m.xp / m.need * 100)}%"></i></div>
    <div class="tiles">${tile(n(s.broken), 'blocks broken')}${tile(n(s.planted), 'seeds planted')}${tile(n(s.harvested), 'trees harvested')}${tile(n(s.spliced), 'trees spliced')}${tile(n(s.trades), 'trades')}${tile(n(s.sold), 'market sales')}</div>
    <p class="dim">${m.recipes} of ${SG.RECIPES.length} splices found. Played ${span(m.played)} since ${new Date(m.created).toLocaleDateString(undefined, { month: 'long', year: 'numeric' })}.</p>`;
  const w = Object.values(m.worn || {}).filter((id) => ITEMS[id]);
  $('#ppMore').innerHTML = `<h3>Badges</h3><div class="badges">${BADGES.map(([k, name, what, icon, at]) => { const g = at.filter((x) => (s[k] || 0) >= x).length, next = at[g]; return `<div class="badge g${g}" title="${n(s[k])} ${what}${next ? `. Next grade at ${n(next)}` : ''}"><span>${img(icon)}</span><b>${name}</b><small>${g ? ['Bronze', 'Silver', 'Gold'][g - 1] : `${n(s[k])} of ${n(next)}`}</small></div>`; }).join('')}</div>
    ${w.length ? `<h3>Wearing</h3><div class="chips">${w.map((id) => `<span>${img(id)}${esc(ITEMS[id].name)}</span>`).join('')}</div>` : ''}
    ${m.owns.length ? `<h3>${mine ? 'Your' : 'Their'} worlds</h3><div class="chips">${m.owns.map((x) => `<span>${img(SLOCK)}${esc(x)}</span>`).join('')}</div>` : ''}`;
}
$('#ppTrade').onclick = () => { send({ t: 'trade_req', to: popPlayer }); show('ppop', false); };
$('#ppMsg').onclick = () => { show('ppop', false); openChat(); $('#chatin').value = `/msg ${popPlayer} `; };
$('#ppKick').onclick = () => { send({ t: 'mod', act: 'kick', name: popPlayer }); show('ppop', false); };
$('#ppBan').onclick = () => { if (performance.now() - banArmed > 4000) { banArmed = performance.now(); $('#ppBan').textContent = 'Tap again to ban'; return; } send({ t: 'mod', act: 'ban', name: popPlayer }); show('ppop', false); };
// ======================= FRIENDS =======================
let friends = { friends: [], asks: [], sent: [], hide: false }, popRel = 'none', sureAt = 0, sureWho = '';
// Buttons that undo a friendship want a second tap.
function sure(b, who, text) { if (sureWho === who && performance.now() - sureAt < 4000) { sureWho = ''; return true; } sureWho = who; sureAt = performance.now(); b.textContent = text; return false; }
const befriend = (act, name) => send({ t: 'friend', act, name });
function friendButton(rel) { popRel = rel; const b = $('#ppFriend'); show('ppFriend', rel !== 'me'); b.disabled = rel === 'sent'; b.classList.toggle('go', rel === 'asked'); b.textContent = { none: 'Add friend', sent: 'Request sent', asked: 'Accept friend request', friend: 'Remove friend' }[rel] || ''; }
$('#ppFriend').onclick = (e) => { if (popRel === 'friend') { if (sure(e.target, popPlayer, 'Tap again to remove')) befriend('remove', popPlayer); } else befriend(popRel === 'asked' ? 'accept' : 'add', popPlayer); };
function renderFriends() {
  const F = friends, n = F.asks.length; document.querySelectorAll('.askdot').forEach((e) => { e.classList.toggle('hidden', !n); }); if (isOpen('finvite') && !F.asks.some((a) => a.name === $('#finvite').dataset.from)) show('finvite', false);
  if (isOpen('ppop') && popPlayer) friendButton(popPlayer === myName ? 'me' : F.friends.some((a) => a.name === popPlayer) ? 'friend' : F.asks.some((a) => a.name === popPlayer) ? 'asked' : F.sent.includes(popPlayer) ? 'sent' : 'none');
  if (!isOpen('friends')) return; $('#frHide').checked = !!F.hide;
  const btn = (act, text, cls = '') => `<button class="btn small ${cls}" data-act="${act}">${text}</button>`, row = (a, sub, on, btns) => `<div class="pal" data-name="${esc(a.name)}" data-world="${esc(a.world || '')}"><i class="${on ? 'on' : ''}"></i><div class="grow"><b>${esc(a.name)}</b><small>${sub}</small></div>${btns}</div>`;
  const list = [...F.friends].sort((a, b) => b.online - a.online || b.seen - a.seen || a.name.localeCompare(b.name)), here = (a) => a.world && a.world === world?.name;
  $('#frCount').textContent = list.length ? `${list.filter((a) => a.online).length} of ${list.length} online` : '';
  $('#frList').innerHTML = (n ? `<h3>Wants to be friends</h3>${F.asks.map((a) => row(a, `Level ${a.level}`, a.online, btn('accept', 'Accept', 'go') + btn('decline', 'Decline'))).join('')}` : '')
    + (list.length ? `<h3>Your friends</h3>${list.map((a) => row(a, `Level ${a.level}. ${here(a) ? '<em>Here with you</em>' : a.world ? `In world <em>${esc(a.world)}</em>` : a.hidden ? 'Online, world hidden' : a.online ? 'Online, choosing a world' : a.seen ? `Last seen ${ago(a.seen)}` : 'Offline'}`, a.online, (a.world && !here(a) ? btn('visit', 'Join', 'go') : '') + (a.online && world ? btn('msg', 'Message') : '') + btn('remove', 'Remove'))).join('')}` : n ? '' : '<p class="dim">Nobody here yet. Type a name above, or hold the Wrench and click the wrench beside a player to add them.</p>')
    + (F.sent.length ? `<h3>Waiting for an answer</h3>${F.sent.map((name) => row({ name }, 'Request sent', false, btn('cancel', 'Cancel'))).join('')}` : '');
}
$('#frHide').onchange = (e) => send({ t: 'privacy', hide: e.target.checked });
function openFriends() { closeModals(); show('friends'); renderFriends(); send({ t: 'friends' }); }
for (const id of ['friendsBtn', 'friendsBtn2', 'menuFriends']) $('#' + id).onclick = openFriends;
$('#frList').onclick = (e) => {
  const b = e.target.closest('[data-act]'), r = b?.closest('.pal'); if (!b) return; const { name, world: to } = r.dataset, act = b.dataset.act;
  if (act === 'visit') { closeModals(); return send({ t: 'join', world: to }); }
  if (act === 'msg') { closeModals(); openChat(); $('#chatin').value = `/msg ${name} `; return; }
  if (act === 'remove' && !sure(b, name, 'Sure?')) return; befriend(act, name);
};
const addTyped = () => { const i = $('#frName'), v = i.value.trim(); if (v) befriend('add', v); i.value = ''; }; $('#frAdd').onclick = addTyped; $('#frName').onkeydown = (e) => { if (e.key === 'Enter') addTyped(); };
setInterval(() => { if (isOpen('friends') && !document.hidden) send({ t: 'friends' }); }, 5000);     // who is online, and where
function askedBy(name) { $('#finvFrom').textContent = name; $('#finvite').dataset.from = name; show('finvite'); }
$('#finvYes').onclick = () => { befriend('accept', $('#finvite').dataset.from); show('finvite', false); }; $('#finvNo').onclick = () => show('finvite', false);   // stays in the list until answered

for (const [b, ok] of [['invYes', true], ['invNo', false]]) $('#' + b).onclick = () => { send({ t: 'trade_respond', from: $('#invite').dataset.from, ok }); show('invite', false); };
function renderTrade() {
  const T = tradeSt; if (!T) return; $('#trTitle').textContent = `Trading with ${T.with}`; $('#trTheirsTitle').textContent = `${T.with} gives`;
  const fill = (el, items, cb) => { el.innerHTML = ''; for (const [id, n] of Object.entries(items)) { const s = slotEl(+id, n); if (cb) { s.title += ' (click to remove)'; s.onclick = () => cb(+id); } el.appendChild(s); } };
  fill($('#trMine'), T.mine, (id) => { const o = { ...T.mine }; delete o[id]; send({ t: 'trade_offer', items: o }); }); fill($('#trTheirs'), T.theirs);
  $('#trMineBox').classList.toggle('ok', T.myAcc); $('#trTheirsBox').classList.toggle('ok', T.theirAcc);
  const g = $('#trInv'); g.innerHTML = ''; for (const id of invIds().slice(2)) { const s = slotEl(id, inv[id], { sel: id === trPick }); s.onclick = () => { trPick = id; renderTrade(); }; g.appendChild(s); }
  const row = $('#trAddRow'); row.innerHTML = '';
  if (trPick && inv[trPick]) { row.innerHTML = `<b>${esc(ITEMS[trPick].name)}</b><input class="field" type="number" id="trN" min="1" max="${inv[trPick]}" value="${T.mine[trPick] || 1}" aria-label="Amount"><button class="btn" id="trAdd">Offer</button>`; $('#trAdd').onclick = () => send({ t: 'trade_offer', items: { ...T.mine, [trPick]: clamp(Math.floor(+$('#trN').value || 1), 1, inv[trPick]) } }); }
  $('#trStatus').textContent = T.myAcc && !T.theirAcc ? `Waiting for ${T.with}` : T.theirAcc ? `${T.with} has accepted. Check it over.` : 'Any change means you both accept again.'; $('#trAccept').disabled = T.myAcc; $('#trAccept').textContent = T.myAcc ? 'Accepted' : 'Accept';
}
$('#trAccept').onclick = () => tradeSt && send({ t: 'trade_accept', v: tradeSt.v }); $('#trCancel').onclick = () => send({ t: 'trade_cancel' });

// ======================= WORLD MENU =======================
$('#logoutBtn').onclick = () => send({ t: 'logout' });
const previews = new Map();                      // world name -> { pv, cv }
const paintQueue = []; let painting = false;
// A real picture of the land around the door, painted with the same tiles the game uses.
function paintPreview(name) {
  const e = previews.get(name); if (!e || e.done) return; e.done = true;
  const PW = 20, PH = 13, k = 16, { fg, bg, trees } = e.pv, w = { fg: new Uint16Array(W * H), bg: new Uint16Array(W * H) }, X = 4, Y = 4, g = e.cv.getContext('2d');
  for (let y = -1; y <= PH; y++) for (let x = -1; x <= PW; x++) { const i = clamp(y, 0, PH - 1) * PW + clamp(x, 0, PW - 1), o = (y + Y) * W + x + X; w.fg[o] = fg.charCodeAt(i) - 48; w.bg[o] = bg.charCodeAt(i) - 48; }
  const sky = g.createLinearGradient(0, 0, 0, PH * k * .7); sky.addColorStop(0, '#4d8fc0'); sky.addColorStop(1, '#d3e2da'); g.fillStyle = sky; g.fillRect(0, 0, PW * k, PH * k);
  g.imageSmoothingQuality = 'high'; g.save(); g.scale(k / 64, k / 64); g.translate(-X * 64, -Y * 64); const tiles = [];
  for (let y = Y; y < Y + PH; y++) for (let x = X; x < X + PW; x++) { const b = w.bg[y * W + x], f = w.fg[y * W + x]; if (b) stampAt(g, w, 'bg', b, x, y); if (f) tiles.push([f, x, y]); else if (b) { g.fillStyle = 'rgba(12,7,5,.45)'; g.fillRect(x * 64, y * 64, 64, 64); } }
  tiles.sort((a, b) => (PRIO[a[0]] ?? 9) - (PRIO[b[0]] ?? 9));
  for (const [f, x, y] of tiles) if (CONNECT.has(f)) stampAt(g, w, 'fg', f, x, y);
  for (const [f, x, y] of tiles) { if (f === 5 && !SG.isSolid(nbr(w, 'fg', x, y - 1))) g.drawImage(turf(Math.floor(hash01(x, y, 2) * 4)), x * 64, y * 64 - 14); if (OBJ[f]) g.drawImage(objImg(f), x * 64, y * 64 - 32, 64, 96); }
  g.scale(2, 2); const now = sNow(); for (const [x, y, s, t] of trees) drawTree(g, { s, t }, x + X, y + Y, 0, now); g.restore();
}
function paintNext() { const n = paintQueue.shift(); if (!n) { painting = false; return; } paintPreview(n); setTimeout(paintNext, 0); }   // one at a time, so the menu never stutters
function previewCanvas(w) {
  let e = previews.get(w.name); if (!w.pv) return e?.cv;
  if (!e || JSON.stringify(e.pv) !== JSON.stringify(w.pv)) { const cv = canvas(320, 208); cv.setAttribute('aria-hidden', 'true'); previews.set(w.name, (e = { pv: w.pv, cv })); paintQueue.push(w.name); if (!painting) { painting = true; setTimeout(paintNext, 0); } }
  return e.cv;
}
let browseQ = '', browseTimer = 0, browseSig = '';
const askWorlds = (lite) => send({ t: 'browse', q: browseQ, lite });
function gotBrowse(m) {
  if (world || !isOpen('menuScreen') || m.worlds.q !== browseQ) return;
  const l = m.worlds, all = [...(l.found || []), ...(l.busy || []), ...(l.yours || []), ...(l.recent || []), ...(l.more || [])];
  if (m.lite && all.some((w) => !previews.has(w.name))) return askWorlds(false);
  renderWorldList(l);
}
function renderWorldList(l) {
  if (l.q !== browseQ) { browseQ = ''; $('#wname').value = ''; }      // back from a world: start fresh
  $('#wonline').textContent = `${l.online} online`;
  const sig = JSON.stringify([l.q, ...[l.found, l.yours, l.busy, l.recent, l.more].map((a) => a?.map((w) => [w.name, w.players, w.owner]))]);
  if (sig === browseSig && !l.found && ![l.yours, l.busy, l.recent, l.more].some((a) => a.some((w) => w.pv))) return; browseSig = sig;   // nothing new: leave the page alone
  const el = $('#worldlist'), top = el.scrollTop, focus = document.activeElement?.dataset?.world; el.innerHTML = '';
  const group = (title, list) => {
    if (!list?.length) return;
    const s = document.createElement('section'); s.innerHTML = `<h3>${title}</h3><div class="orbs"></div>`;
    for (const w of list) {
      const b = document.createElement('button'), mine = w.owner === myName; b.className = 'orb' + (w.players ? ' busy' : '') + (w.players > 4 ? ' big' : ''); b.dataset.world = w.name;
      b.innerHTML = `<span class="pic"></span><b>${esc(w.name)}</b><small>${w.players ? `${w.players} playing` : mine ? 'yours' : w.owner ? esc(w.owner) + "'s" : 'unclaimed'}</small>${w.owner ? `<img class="lk" src="${iconURL(SLOCK)}" alt="Locked">` : ''}`;
      b.style.setProperty('--d', -(hash01(w.name.charCodeAt(0) * 7 + w.name.length, w.name.charCodeAt(w.name.length - 1)) * 6).toFixed(2) + 's');
      const cv = previewCanvas(w); if (cv) b.firstChild.appendChild(cv);
      b.onclick = () => send({ t: 'join', world: w.name }); s.lastChild.appendChild(b);
    }
    el.appendChild(s);
  };
  if (l.found) group(l.found.length ? `Worlds with \u201c${esc(l.q)}\u201d in the name` : '', l.found);
  else { group('People are here now', l.busy); group('Your worlds', l.yours); group("Where you've been", l.recent); group('Worth a look', l.more); }
  if (!el.children.length) el.innerHTML = `<p>${l.q ? 'No world has that in its name. Press Enter to make it.' : 'No worlds yet. Name one and it exists.'}</p>`;
  const hit = l.found?.find((w) => w.name === l.q);
  $('#whint').textContent = !l.q ? 'Type any name. If nobody has been there yet, the world is new and yours to claim.' : !hit ? `${l.q} doesn't exist yet. You'd be the first one in.` : hit.owner ? (hit.owner === myName ? `${l.q} is yours.` : `${l.q} belongs to ${hit.owner}. You can visit, but not build.`) : `${l.q} is unclaimed. Anyone can build there.`;
  $('#wjoin').textContent = l.q && !hit ? 'Create' : 'Enter';
  el.scrollTop = top; if (focus) el.querySelector(`[data-world="${focus}"]`)?.focus({ preventScroll: true });
}
$('#wname').addEventListener('input', () => { browseQ = $('#wname').value.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 16); clearTimeout(browseTimer); browseTimer = setTimeout(() => askWorlds(false), 160); });
setInterval(() => { if (!world && myName && isOpen('menuScreen') && !document.hidden) askWorlds(true); }, 5000);
$('#wjoin').onclick = () => send({ t: 'join', world: $('#wname').value }); $('#wname').addEventListener('keydown', (e) => e.key === 'Enter' && $('#wjoin').click());
$('#wrandom').onclick = () => { const a = ['OLD', 'RED', 'LOW', 'FAR', 'MOSS', 'IRON', 'SALT', 'FOX', 'ELM', 'ASH', 'WREN', 'COLD'], b = ['HOLLOW', 'FIELD', 'WICK', 'MOOR', 'GATE', 'HILL', 'FORD', 'QUARRY', 'HARBOR', 'WELL'], r = (x) => x[Math.random() * x.length | 0]; send({ t: 'join', world: r(a) + r(b) }); };
