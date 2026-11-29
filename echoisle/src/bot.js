// Simple bot: used by tests/test.js and the ?sandbox practice mode. Bot.next(g, pid) returns pid's next action or null.
const Bot = (function () {
  const E = (typeof Engine !== 'undefined') ? Engine : require('./engine.js');
  const CFG = { greed: 1.0, open: 0.3, buyGold: 4, buyChance: 0.5 };   // tuned by tests/test.js
  const rnd = a => a[Math.floor(Math.random() * a.length)];

  // Who has to act next: anyone still picking or discarding, otherwise the player whose turn it is.
  function actor(g) {
    if (g.phase === 'pick') return Object.keys(g.picks)[0];
    if (g.phase === 'discard') return Object.keys(g.discard)[0];
    if (g.phase === 'bid' || g.phase === 'draw') return g.players[g.turn].id;
    return null;
  }
  const neighbours = s => E.moves(s).map(m => m.dest);
  // how much p wants the expedition to stop at site s (its own secret cards), plus a little for what's next door
  function own(p, s) {
    let v = 0;
    p.treasures.forEach(id => { if (E.GOAL[id].site === s) v += E.GOAL[id].value; });
    p.curses.forEach(id => { if (E.GOAL[id].site === s) v += E.GOAL[id].value; });
    return v;
  }
  function want(p, s) { if (s === E.CAMP) return 0; return own(p, s) + 0.3 * Math.max(0, ...neighbours(s).map(n => own(p, n))); }
  // which card kinds p would like: the path types that lead to its treasure sites
  function interest(p) {
    const w = { mountain: 0.2, sand: 0.2, jungle: 0.2, boat: 0.2 };
    p.treasures.forEach(id => { const s = E.GOAL[id].site;
      E.PATHS.forEach(pa => { if (pa.a === s || pa.b === s) { const k = E.payKind(pa.type); w[k === 'water' ? 'boat' : k] += E.GOAL[id].value / 6; } }); });
    return w;
  }
  function bestCard(g, p) {
    const w = interest(p), score = c => w[c] / (1 + p.hand[c]);
    let best = null, bs = -1;
    g.row.forEach((c, i) => { if (c && score(c) > bs) { bs = score(c); best = i; } });
    const avg = E.CARDS.reduce((s, c) => s + score(c), 0) / 4;
    if (best === null || bs < avg) return g.deck.length || g.discardPile.length ? { from: 'deck' } : best === null ? null : { slot: best };
    return { slot: best };
  }

  function next(g, pid) {
    const p = g.players.find(p => p.id === pid), i = g.players.indexOf(p);
    if (g.phase === 'pick') {
      const pk = g.picks[pid]; if (!pk) return null;
      const keep = pk.options.slice().sort((a, b) => E.GOAL[b].value - E.GOAL[a].value + (Math.random() - 0.5)).slice(0, pk.keep);
      return { type: 'pick', keep };
    }
    if (g.phase === 'discard') {
      const n = g.discard[pid]; if (!n) return null;
      const w = interest(p), left = { ...p.hand }, cards = {};
      for (let k = 0; k < n; k++) { const c = E.CARDS.filter(c => left[c] > 0).sort((a, b) => w[a] / left[a] - w[b] / left[b])[0]; left[c]--; cards[c] = (cards[c] || 0) + 1; }
      return { type: 'discard', cards };
    }
    if (g.turn !== i) return null;
    if (g.phase === 'draw') {
      if (g.draw.stage === 'buy' && !(p.gold > CFG.buyGold && E.handSize(p.hand) < E.HAND_LIMIT - 1 && Math.random() < CFG.buyChance)) return { type: 'skip' };
      const c = bestCard(g, p);
      if (!c) return { type: 'skip' };
      return c.from ? { type: 'take', from: 'deck' } : { type: 'take', slot: c.slot };
    }
    if (g.phase === 'bid') {
      const high = g.bid.high;
      const opts = E.moves(g.site).map(m => ({ m, v: want(p, m.dest), cap: E.capacity(p.hand, m.type) }));
      const base = high ? want(p, high.dest) : 0;
      const min = high ? high.amount + 1 : 0;
      const ok = opts.filter(o => o.cap >= min).sort((a, b) => b.v - a.v + (Math.random() - 0.5) * 0.1);
      if (!high) { // the leader must open; bid a little on the best place it can pay for
        const o = ok[0];
        return { type: 'bid', path: o.m.path, dest: o.m.dest, amount: Math.min(o.cap, Math.max(0, Math.floor((o.v - 1) * CFG.open))) };
      }
      const o = ok[0];
      if (!o) return { type: 'pass' };
      const gain = o.v - base;
      if (gain <= 0.5 || min > gain * CFG.greed + 1) return { type: 'pass' };
      return { type: 'bid', path: o.m.path, dest: o.m.dest, amount: min };
    }
    return null;
  }
  return { next, actor, CFG };
})();
if (typeof module !== 'undefined') module.exports = Bot;
