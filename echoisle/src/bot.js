// Simple bot: used by tests/test.js and the ?sandbox practice mode. Bot.next(g, pid) returns pid's next action or null.
const Bot = (function () {
  const E = (typeof Engine !== 'undefined') ? Engine : require('./engine.js');
  const CFG = { greed: 1.0, open: 0.3, buyGold: 4, buyChance: 0.5, smallPot: 0.25 };   // tuned by tests/test.js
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
    const w = { mountain: 0.2, sand: 0.2, jungle: 0.2, boat: 0.2, final: 0.5, hex: 0.5 };
    p.treasures.forEach(id => { const s = E.GOAL[id].site;
      E.PATHS.forEach(pa => { if (pa.a === s || pa.b === s) { const k = E.payKind(pa.type); w[k === 'water' ? 'boat' : k] += E.GOAL[id].value / 6; } }); });
    return w;
  }
  function bestCard(g, p) {
    const w = interest(p), score = c => w[c] / (1 + p.hand[c]);
    let best = null, bs = -1;
    g.row.forEach((c, i) => { if (c && score(c) > bs) { bs = score(c); best = i; } });
    const avg = E.TRAVEL.reduce((s, c) => s + score(c), 0) / 4;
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
    if (g.phase === 'bid') return g.bid.mode === 'classic' ? classic(g, p) : shared(g, p);
    return null;
  }
  // ---- classic bidding: one bid at a time ----
  function classic(g, p) {
    const high = g.bid.high;
    const opts = E.moves(g.site).map(m => ({ m, v: want(p, m.dest), cap: E.capacity(p.hand, m.type) }));
    const base = high ? want(p, high.dest) : 0, min = high ? high.amount + 1 : 0;
    const ok = opts.filter(o => o.cap >= min).sort((a, b) => b.v - a.v + (Math.random() - 0.5) * 0.1);
    if (!high) { const o = ok[0]; return { type: 'bid', path: o.m.path, dest: o.m.dest, amount: Math.min(o.cap, Math.max(0, Math.floor((o.v - 1) * CFG.open))) }; }
    const hex = hexMove(g, p, high.pid, base); if (hex) return hex;
    const o = ok[0];
    if (!o) return { type: 'pass' };
    const gain = o.v - base;
    if (gain <= 0.5 || min > gain * CFG.greed + 1) return { type: 'pass' };
    return { type: 'bid', path: o.m.path, dest: o.m.dest, amount: min, finalWord: p.hand.final > 0 && min >= E.FINAL_MIN && o.v >= 5 };
  }
  // Hex the main backer of a route that hurts us (a free extra on our turn)
  function hexMove(g, p, victim, value) {
    if (!p.hand.hex || value > -3 || !victim || victim === p.id || g.bid.hexed[victim]) return null;
    return { type: 'hex', target: victim };
  }

  // ---- shared bidding: pots ----
  // Back pots heading where we gain, oppose (back a rival pot or open one) when the leading pot goes somewhere bad, else pass.
  function shared(g, p) {
    const b = g.bid, lead = E.leadingPot(b), cur = E.potOf(g, p.id);
    const firstOpen = !b.opened;
    const routes = E.moves(g.site).map(m => {
      const info = E.commitInfo(g, p.id, m.path, m.dest);
      return { m, v: want(p, m.dest), pot: info.target, info };
    });
    if (firstOpen) { // the leader opens; 0 is allowed
      const o = routes.slice().sort((a, b) => b.v - a.v + (Math.random() - 0.5) * 0.1)[0];
      return { type: 'commit', path: o.m.path, dest: o.m.dest, amount: Math.min(o.info.max, Math.max(0, Math.floor((o.v - 1) * CFG.open))) };
    }
    const vLead = lead ? want(p, lead.dest) : 0;
    // what it takes for a route's pot to lead: strictly more than the leader (ties go to the older pot)
    const need = r => { if (!lead || (r.pot && r.pot === lead)) return 0; return lead.total + 1 - (r.pot ? r.pot.total : 0); };
    const leadBacker = lead && lead.contribs.slice().sort((a, b) => b.amount - a.amount)[0].pid;
    const hex = hexMove(g, p, leadBacker, vLead); if (hex) return hex;
    // already in a pot: top it up if it lost the lead and it's worth it; otherwise stay
    if (cur && cur.contribs.some(c => c.pid === p.id && c.amount > 0)) {
      const r = routes.find(r => r.pot === cur);
      if (cur === lead) return { type: 'pass' };
      const gap = need(r), gain = r.v - vLead, have = r.info.carried;
      if (gap > 0 && gap <= r.info.max && have + gap <= gain * CFG.greed + 1) return commit(p, r, gap);
      // sole contributor of a hopeless pot: switch to backing a better pot we can afford
      if (cur.contribs.length === 1) {
        const alt = routes.filter(x => x !== r && x.pot && x.v > r.v + 1 && x.info.max >= 0).sort((a, b) => b.v - a.v)[0];
        if (alt) { const extra = Math.max(0, need(alt) - have); if (have + extra >= 1 && extra <= alt.info.max) return commit(p, alt, extra); }
      }
      return { type: 'pass' };
    }
    // free agent: the best route for us (an existing pot or a new one)
    const cands = routes.map(r => ({ r, gain: r.v - vLead, gap: Math.max(1, need(r)) }))
      .filter(c => c.gain > 0.5 && c.gap <= c.r.info.max).sort((a, b) => b.gain - a.gain + (Math.random() - 0.5) * 0.2);
    const c = cands[0];
    if (c && c.gap <= c.gain * CFG.greed + 1) return commit(p, c.r, c.gap);
    // the leading pot is good for us but under threat: back it with 1
    if (lead && vLead > 1) {
      const rival = b.pots.filter(x => x !== lead).sort((a, b) => b.total - a.total)[0];
      const r = routes.find(r => r.pot === lead);
      if (rival && lead.total - rival.total <= 1 && r.info.max >= 1) return commit(p, r, 1);
    }
    // a small pot we like: put 1 on it and hope others join
    if (c && c.r.info.max >= 1 && Math.random() < CFG.smallPot) return commit(p, c.r, 1);
    return { type: 'pass' };
  }
  function commit(p, r, amount) {
    const total = (r.pot ? r.pot.total : 0) + amount + (r.info.switching ? r.info.carried : 0);
    return { type: 'commit', path: r.m.path, dest: r.m.dest, amount, finalWord: p.hand.final > 0 && total >= E.FINAL_MIN && r.v >= 5 };
  }
  return { next, actor, CFG };
})();
if (typeof module !== 'undefined') module.exports = Bot;
