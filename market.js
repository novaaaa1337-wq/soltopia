// Marketplace. Listed items leave the seller's backpack and are held here until sold or cancelled,
// so a sale goes through whether or not the seller is online. Proceeds wait in acc.proceeds until collected.
module.exports = function createMarket({ store, ITEMS, accounts, sessions, send, msg, isLockId, fits, addItem, fixWorn, sendInv, spendSlock, stat, migrate, saveEcon }) {
  const MAX_EACH = 12, MAX_ALL = 3000, MAX_PRICE = 1000000;
  const data = { next: 1, listings: {}, sales: [], ...store };
  const pub = (l) => ({ lid: l.lid, item: l.item, n: l.n, price: l.price, seller: l.name, at: l.at });
  const watchers = (o) => { for (const s of sessions) if (s.acc && s.marketOpen) send(s, o); };
  const mine = (s) => Object.values(data.listings).filter((l) => l.seller === s.name.toLowerCase());
  const int = (v) => (Number.isFinite(+v) ? Math.floor(+v) : 0);
  const purse = (s) => send(s, { t: 'market_purse', proceeds: s.acc.proceeds || 0 });

  return {
    data,
    handlers: {
      market_open(s) {
        s.marketOpen = true;
        send(s, { t: 'market', listings: Object.values(data.listings).map(pub), sales: data.sales.slice(-400), proceeds: s.acc.proceeds || 0, max: MAX_EACH });
      },
      market_close(s) { s.marketOpen = false; },
      market_list(s, m) {
        const id = int(m.id), n = int(m.n), price = int(m.price), it = ITEMS[id];
        if (!it || !(s.acc.inv[id] > 0)) return;
        if (s.trade) return msg(s, 'Finish your trade first.');
        if (isLockId(id)) return msg(s, 'Solana Locks are the currency here. They can\'t be listed.');
        if (n < 1 || n > s.acc.inv[id]) return msg(s, 'You don\'t have that many.');
        if (price < 1 || price > MAX_PRICE) return msg(s, 'Set a price between 1 and 1,000,000 locks.');
        if (mine(s).length >= MAX_EACH) return msg(s, `You can have ${MAX_EACH} listings at a time.`);
        if (Object.keys(data.listings).length >= MAX_ALL) return msg(s, 'The marketplace is full right now.');
        const l = { lid: data.next++, item: id, n, price, seller: s.name.toLowerCase(), name: s.name, at: Date.now() };
        addItem(s.acc, id, -n); data.listings[l.lid] = l; saveEcon();
        fixWorn(s); sendInv(s); watchers({ t: 'market_add', l: pub(l) }); msg(s, `Listed ${n} ${it.name} for ${price} locks.`);
      },
      market_cancel(s, m) {
        const l = data.listings[int(m.lid)]; if (!l || l.seller !== s.name.toLowerCase()) return;
        if (!fits(s.acc, { [l.item]: l.n })) return msg(s, 'Make room in your backpack first.');
        delete data.listings[l.lid]; addItem(s.acc, l.item, l.n); saveEcon();
        sendInv(s); watchers({ t: 'market_del', lid: l.lid });
      },
      market_buy(s, m) {
        const l = data.listings[int(m.lid)];
        if (!l) return msg(s, 'Someone else just bought that.');
        if (l.seller === s.name.toLowerCase()) return msg(s, 'That\'s your own listing.');
        if (int(m.price) !== l.price) return;
        if (s.trade) return msg(s, 'Finish your trade first.');
        if (!fits(s.acc, { [l.item]: l.n })) return msg(s, 'Make room in your backpack first.');
        if (!spendSlock(s.acc, l.price)) return msg(s, `You need ${l.price} locks for that.`);
        delete data.listings[l.lid]; addItem(s.acc, l.item, l.n);
        const seller = accounts[l.seller];
        if (seller) { migrate(seller); seller.proceeds += l.price; seller.stats.sold++; }
        const sale = { item: l.item, n: l.n, price: l.price, at: Date.now() };
        data.sales.push(sale); if (data.sales.length > 1000) data.sales.splice(0, 200);
        saveEcon(); sendInv(s); watchers({ t: 'market_del', lid: l.lid, sale });
        msg(s, `Bought ${l.n} ${ITEMS[l.item].name}.`);
        const o = [...sessions].find((x) => x.acc && x.acc === seller);
        if (o) { msg(o, `${s.name} bought your ${l.n} ${ITEMS[l.item].name} for ${l.price} locks.`); purse(o); }
      },
      market_collect(s) {
        const n = s.acc.proceeds || 0; if (!n) return;
        // pay out in the compact form when it is a large sum
        const big = Math.floor(n / 100), pay = {}; if (big) pay[51] = big; if (n % 100) pay[50] = n % 100;
        if (!fits(s.acc, pay)) return msg(s, 'Make room in your backpack first.');
        s.acc.proceeds = 0; for (const [id, k] of Object.entries(pay)) addItem(s.acc, +id, k);
        saveEcon(); sendInv(s); purse(s); msg(s, `Collected ${n} lock${n > 1 ? 's' : ''}.`);
      },
    },
    purse,
  };
};
