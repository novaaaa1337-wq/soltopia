// ======================= WALLETS =======================
// Every modern Solana wallet (Phantom, Solflare, Backpack, OKX, Coinbase, Trust, Magic Eden, Exodus…) announces itself
// through the Wallet Standard. Older injected providers are picked up as a fallback.
let wallet = null, walletAddr = null;
const wallets = new Map();
const short = (a) => (a ? a.slice(0, 4) + '…' + a.slice(-4) : '');
const store = (k, v) => { try { v == null ? localStorage.removeItem(k) : localStorage.setItem(k, v); } catch {} };
const load = (k) => { try { return localStorage.getItem(k); } catch { return null; } };
const B58 = '123456789ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz';
function b58encode(bytes) {
  let n = 0n; for (const b of bytes) n = n * 256n + BigInt(b);
  let out = ''; while (n > 0n) { out = B58[Number(n % 58n)] + out; n /= 58n; }
  for (const b of bytes) { if (b === 0) out = '1' + out; else break; }
  return out;
}
function b58decode(str) {
  let n = 0n;
  for (const ch of str) { const v = B58.indexOf(ch); if (v < 0) throw new Error('bad base58'); n = n * 58n + BigInt(v); }
  const out = [];
  while (n > 0n) { out.unshift(Number(n % 256n)); n /= 256n; }
  for (const ch of str) { if (ch === '1') out.unshift(0); else break; }
  return new Uint8Array(out);
}

// ---- built-in "Grow Wallet": a real Solana keypair generated and kept in this browser ----
// Its private key can be exported any time and imported into Phantom, Solflare, Backpack or the Solana CLI.
const LOCAL_KEY = 'sg_localkey';
function localAdapter() {
  const sk = load(LOCAL_KEY);
  if (!sk || typeof nacl === 'undefined') return null;
  let kp; try { kp = nacl.sign.keyPair.fromSecretKey(b58decode(sk)); } catch { return null; }
  return {
    name: 'Grow Wallet', icon: null, local: true, address: b58encode(kp.publicKey), secret: kp.secretKey,
    async connect() { return this.address; },
    async signMessage(bytes) { return nacl.sign.detached(bytes, kp.secretKey); },
    disconnect() {},
  };
}
function createLocalWallet() {
  if (typeof nacl === 'undefined') { $('#lerr').textContent = 'Could not load the wallet library. Check your connection and refresh.'; return null; }
  if (localAdapter()) return localAdapter();
  store(LOCAL_KEY, b58encode(nacl.sign.keyPair().secretKey)); navigator.storage?.persist?.().catch(() => {});   // ask the browser not to clear the key
  return localAdapter();
}

function stdAdapter(w) {
  return {
    name: w.name, icon: w.icon, account: null,
    async connect() {
      const { accounts } = await w.features['standard:connect'].connect();
      this.account = accounts.find((a) => a.chains?.some((c) => c.startsWith('solana:'))) || accounts[0];
      if (!this.account) throw new Error('No account');
      return this.account.address;
    },
    async signMessage(bytes) { const [r] = await w.features['solana:signMessage'].signMessage({ account: this.account, message: bytes }); return r.signature; },
    disconnect() { try { w.features['standard:disconnect']?.disconnect(); } catch {} },
  };
}
function legacyAdapter(name, prov) {
  return {
    name, icon: null,
    async connect() { const r = await prov.connect(); return (r?.publicKey || prov.publicKey).toString(); },
    async signMessage(bytes) { const r = await prov.signMessage(bytes, 'utf8'); return r.signature || r; },
    disconnect() { try { prov.disconnect?.(); } catch {} },
  };
}
const walletApi = {
  register(...list) {
    for (const w of list) {
      if (w.chains?.some((c) => c.startsWith('solana:')) && w.features?.['standard:connect'] && w.features?.['solana:signMessage']) wallets.set(w.name, stdAdapter(w));
    }
    renderWallets();
    return () => {};
  },
};
addEventListener('wallet-standard:register-wallet', (e) => { try { e.detail(walletApi); } catch {} });
try { dispatchEvent(new CustomEvent('wallet-standard:app-ready', { detail: walletApi })); } catch {}
function addLegacyWallets() {
  const found = [['Phantom', window.phantom?.solana], ['Solflare', window.solflare], ['Backpack', window.backpack], ['Glow', window.glowSolana],
    ['Coinbase Wallet', window.coinbaseSolana], ['Trust Wallet', window.trustwallet?.solana], ['Exodus', window.exodus?.solana], ['OKX Wallet', window.okxwallet?.solana]];
  for (const [n, p] of found) if (p?.connect && p?.signMessage && !wallets.has(n)) wallets.set(n, legacyAdapter(n, p));
  renderWallets();
}

const INSTALL = [['Phantom', 'https://phantom.com/download'], ['Solflare', 'https://solflare.com/download'], ['Backpack', 'https://backpack.app/download']];
function walletButtons(el, onPick) {
  el.innerHTML = '';
  const local = localAdapter();
  for (const a of local ? [local, ...wallets.values()] : wallets.values()) {
    const b = document.createElement('button'); b.className = 'wallet';
    b.innerHTML = (a.icon ? `<img src="${esc(a.icon)}" alt="">` : `<img src="${iconURL(SLOCK)}" alt="">`) + `<span>${esc(a.name)}</span><small>${a.local ? short(a.address) : load('sg_wallet') === a.name ? 'last used' : ''}</small>`;
    b.onclick = () => onPick(a, b); el.appendChild(b);
  }
  $('#createWallet').classList.toggle('hidden', !!local); $('#createNote').classList.toggle('hidden', !!local);
  if (!wallets.size) {
    const here = encodeURIComponent(location.href), ref = encodeURIComponent(location.origin);
    const phone = matchMedia('(pointer:coarse)').matches;
    el.insertAdjacentHTML('beforeend', phone
      ? `<p class="dim">Already have a wallet app? Open Grow inside it.</p><div class="row wrap"><a class="btn" href="https://phantom.app/ul/browse/${here}?ref=${ref}">Phantom</a><a class="btn" href="https://solflare.com/ul/v1/browse/${here}?ref=${ref}">Solflare</a></div>`
      : `<p class="dim">No wallet extension in this browser. Install ${INSTALL.map(([n, u]) => `<a class="gold" href="${u}" target="_blank" rel="noopener">${n}</a>`).join(', ')} and refresh, or have one made for you.</p>`);
  }
}
function renderWallets() {
  walletButtons($('#walletList'), signIn);
}
function walletBusy(on, el) {
  document.querySelectorAll('.wallet').forEach((w) => w.classList.toggle('busy', on));
  if (el?.querySelector && on) el.querySelector('small').textContent = 'waiting for your wallet';
  if (!on) renderWallets();
}

// ---- sign-in: connect → sign message → (new wallet) choose username ----
let signInTimer = null;
async function signIn(adapter, el) {
  $('#lerr').textContent = ''; walletBusy(true, el);
  clearTimeout(signInTimer);   // if the wallet never answers, unlock the buttons so the player can retry
  signInTimer = setTimeout(() => { if (!myName) { walletBusy(false); $('#lerr').textContent = 'No response from your wallet. Please try again.'; } }, 60000);
  try { walletAddr = await adapter.connect(); wallet = adapter; store('sg_wallet', adapter.name); }
  catch (e) { console.warn(e); clearTimeout(signInTimer); $('#lerr').textContent = 'Wallet connection was cancelled.'; return walletBusy(false); }
  try { await ensureWS(); }
  catch { clearTimeout(signInTimer); $('#lerr').textContent = "Can't reach the server right now. Try again in a moment."; return walletBusy(false); }
  send({ t: 'auth_nonce', addr: walletAddr });
}
async function signAuth(message) {
  try { const sig = await wallet.signMessage(new TextEncoder().encode(message)); send({ t: 'auth', sig: Array.from(sig) }); }
  catch (e) { console.warn(e); $('#lerr').textContent = 'You need to sign the message to play.'; walletBusy(false); }
}
$('#nbtn').onclick = () => { $('#nerr').textContent = ''; $('#nbtn').disabled = true; send({ t: 'register', name: $('#nname').value.trim() }); setTimeout(() => ($('#nbtn').disabled = false), 1500); };
$('#nname').addEventListener('keydown', (e) => e.key === 'Enter' && $('#nbtn').click());
$('#nname').addEventListener('input', () => ($('#nname').value = $('#nname').value.replace(/[^A-Za-z0-9_]/g, '')));
$('#createWallet').onclick = () => {
  const a = createLocalWallet(); if (!a) return;
  toast('Wallet made. Save a copy of the key from Menu, Wallet.');
  signIn(a, null);
};

// ---- wallet / export screen ----
function openWalletModal() {
  const local = localAdapter(), mine = local && local.address === linkedWallet;
  $('#wmAddr').textContent = linkedWallet || '';
  $('#wmLocal').classList.toggle('hidden', !mine);
  $('#wmExternal').classList.toggle('hidden', !!mine);
  $('#wmKey').textContent = '••••••••••••••••••••••••••••••••';
  $('#wmReveal').textContent = 'Reveal';
  closeModals(); show('walletModal');
}
$('#wmReveal').onclick = () => {
  const a = localAdapter(); if (!a) return;
  const shown = $('#wmReveal').textContent === 'Hide';
  $('#wmKey').textContent = shown ? '••••••••••••••••••••••••••••••••' : b58encode(a.secret);
  $('#wmReveal').textContent = shown ? 'Reveal' : 'Hide';
};
$('#wmCopy').onclick = async () => { const a = localAdapter(); if (!a) return; try { await navigator.clipboard.writeText(b58encode(a.secret)); toast('Key copied. Keep it secret.'); } catch { toast('Copy failed. Use Reveal and copy it by hand.'); } };
$('#wmCopyAddr').onclick = async () => { try { await navigator.clipboard.writeText(linkedWallet); toast('Address copied.'); } catch {} };
$('#wmDownload').onclick = () => {
  const a = localAdapter(); if (!a) return;
  const url = URL.createObjectURL(new Blob([JSON.stringify(Array.from(a.secret))], { type: 'application/json' }));
  const link = Object.assign(document.createElement('a'), { href: url, download: `grow-wallet-${a.address.slice(0, 6)}.json` });
  link.click(); setTimeout(() => URL.revokeObjectURL(url), 1000);
};
$('#keyBtn').onclick = openWalletModal;
$('#menuWalletBtn').onclick = openWalletModal;
$('#nback').onclick = () => { wallet?.disconnect(); wallet = null; showScreen('login'); };

async function boot(resume = stayIn) {
  try { await ensureWS(); } catch { return; }   // onclose already schedules the next attempt
  $('#lerr').textContent = '';
  const token = load('sg_token');
  if (resume && token) send({ t: 'resume', token }); else showScreen('login');
}

setTimeout(async () => { addLegacyWallets(); await Promise.race([document.fonts.ready, new Promise((r) => setTimeout(r, 600))]); walletsIn = true; reveal(); }, 350);
renderWallets();
boot();

// ======================= LOOP =======================
let last = performance.now(), began = 0;
function frame(now) {
  const dt = Math.min(1 / 30, (now - last) / 1000); last = now;
  update(dt, now); render(now); if (!terrainBusy || world || now - began > 1500) cv.classList.add('ready');       // the picture fades in once it is whole
  requestAnimationFrame(frame);
}
texturesIn.then(() => { last = began = performance.now(); requestAnimationFrame(frame); });
