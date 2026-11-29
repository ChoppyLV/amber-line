// Simple bot: used by tests/test.js and the ?sandbox practice mode. Bot.next(g, pid) returns pid's next action or null.
const Bot = (function () {
  const E = (typeof Engine !== 'undefined') ? Engine : require('./engine.js');
  const CFG = { greed: 1.4, open: 0.5, buyGold: 4, buyChance: 0.5, smallPot: 0.4, goldWeight: 2.5 };   // tuned by tests/test.js
  const rnd = a => a[Math.floor(Math.random() * a.length)];

  // Everyone who has to act now (simultaneous windows), or the player whose turn it is.
  function actors(g) {
    if (g.phase === 'pick') return Object.keys(g.picks);
    if (g.phase === 'discard') return Object.keys(g.discard);
    if (g.phase === 'move') return g.move.by ? [g.players[g.leader].id] : Object.keys(g.move.pending);
    if (g.phase === 'reveal') return Object.keys(g.reveal.pending);
    if (g.phase === 'event') return [g.event.pid];
    if (g.phase === 'bid' || g.phase === 'draw') return [g.players[g.turn].id];
    return [];
  }
  function actor(g) { return actors(g)[0] || null; }
  const neighbours = s => E.moves(s, true).map(m => m.dest);
  // how much p wants the expedition to stop at site s (its own secret cards), plus a little for what's next door
  function own(p, s) {
    let v = 0;
    p.treasures.forEach(id => { if (E.GOAL[id].site === s) v += E.GOAL[id].value; });
    p.curses.forEach(id => { if (E.GOAL[id].site === s) v += E.GOAL[id].value; });
    return v;
  }
  function want(p, s, g) { if (s === E.CAMP) return 0; return own(p, s) + 0.3 * Math.max(0, ...neighbours(s).map(n => own(p, n))) + (g ? destinyPull(g, p, s) : 0); }
  // how a destination (and a route type) moves p's destiny
  function destinyPull(g, p, s) {
    const d = E.DESTINY[p.destiny]; if (!d) return 0;
    const seen = !!g.markers[s];
    switch (d.kind) {
      case 'all': if (d.sites.includes(s) && !seen) { const left = d.sites.filter(x => !g.markers[x]).length; return left === 1 ? d.full - d.per * (d.sites.length - 1) : d.per; } return 0;
      case 'twice': return d.sites.includes(s) && (g.markers[s] || []).length < 2 ? d.per : 0;
      case 'avoid': return d.sites.includes(s) && !seen ? -(d.sites.every(x => !g.markers[x]) ? d.full - d.per * (d.sites.length - 1) : d.per) : 0;
      case 'breadth': return seen ? -1 : 2;
      case 'end': { if (g.nextMarker < 11) return 0; const D = E.distances(d.site); return 2 * ((D[g.site] || 0) - (D[s] || 0)); }
    }
    return 0;
  }
  function routePull(g, p, m) {
    const d = E.DESTINY[p.destiny]; if (!d || m.type !== 'sea' || (d.kind !== 'nosea' && d.kind !== 'sea')) return 0;
    return E.seaPoints(d, g.seaVoyages + 1) - E.seaPoints(d, g.seaVoyages) + (d.kind === 'sea' ? 1 : 0);
  }
  // gold a payment would cost (gliders/airships), or Infinity if p can't pay it
  function goldCost(p, m, total) { const b = E.bestPayment(p, m.type, total); return b ? b.gold * CFG.goldWeight : Infinity; }
  // which card kinds p would like: the path types that lead to its treasure sites
  function interest(p) {
    const w = { mountain: 0.2, sand: 0.2, jungle: 0.2, boat: 0.2, flyer: 0.4, airship: 0.4, translator: 0.35, final: 0.5, hex: 0.5, presson: 0.5, detour: 0.4, bonus_gem: 0.1, bonus_urn: 0.1, bonus_crown: 0.1 };
    p.treasures.forEach(id => { w['bonus_' + E.GOAL[id].sym] += 0.4; });
    const d = E.DESTINY[p.destiny]; if (d && d.kind === 'collect') w[d.card] += 2;
    p.treasures.forEach(id => { const s = E.GOAL[id].site;
      E.PATHS.forEach(pa => { if (pa.a === s || pa.b === s) { const k = E.payKind(pa.type); w[k === 'water' ? 'boat' : k] += E.GOAL[id].value / 6; } }); });
    return w;
  }
  function bestCard(g, p) {
    const w = interest(p), score = c => w[c] / (1 + p.hand[c]);
    let best = null, bs = -1;
    g.row.forEach((c, i) => { if (c && score(c) > bs) { bs = score(c); best = i; } });
    const avg = E.TRAVEL.reduce((s, c) => s + score(c), 0) / E.TRAVEL.length;
    if (best === null || bs < avg) return g.deck.length || g.discardPile.length ? { from: 'deck' } : best === null ? null : { slot: best };
    return { slot: best };
  }

  function next(g, pid) {
    const p = g.players.find(p => p.id === pid), i = g.players.indexOf(p);
    if (g.phase === 'pick') {
      const pk = g.picks[pid]; if (!pk) return null;
      const keep = pk.options.slice().sort((a, b) => E.GOAL[b].value - E.GOAL[a].value + (Math.random() - 0.5)).slice(0, pk.keep);
      return pk.destinies ? { type: 'pick', keep, destiny: pk.destinies[Math.floor(Math.random() * 2)] } : { type: 'pick', keep };
    }
    if (g.phase === 'discard') {
      const n = g.discard[pid]; if (!n) return null;
      const w = interest(p), left = { ...p.hand }, cards = {};
      for (let k = 0; k < n; k++) { const c = E.CARDS.filter(c => left[c] > 0).sort((a, b) => w[a] / left[a] - w[b] / left[b])[0]; left[c]--; cards[c] = (cards[c] || 0) + 1; }
      return { type: 'discard', cards };
    }
    if (g.phase === 'move') {
      if (g.move.by) { if (g.turn !== i) return null; const o = g.move.onward.slice().sort((a, b) => want(p, b.dest, g) - want(p, a.dest, g))[0]; return { type: 'onward', path: o.path, dest: o.dest }; }
      if (!g.move.pending[pid]) return null;
      // Press On if some onward site (the leader picks, so assume the worst of them for us… unless we lead) beats stopping here
      const stay = want(p, g.move.m.dest, g), vals = g.move.onward.map(o => want(p, o.dest, g));
      const after = i === g.leader ? Math.max(...vals) : vals.reduce((s, v) => s + v, 0) / vals.length;
      return after - stay >= 3 ? { type: 'presson' } : { type: 'continue' };
    }
    if (g.phase === 'reveal') {
      if (!g.reveal.pending[pid]) return null;
      const o = E.revealOptions(g, p), detour = o.detour.slice().sort((a, b) => E.GOAL[b].value - E.GOAL[a].value)[0] || null;
      const shown = o.site.concat(detour ? [detour] : []), bonus = {}, left = { ...p.hand };
      shown.forEach(id => { const b = 'bonus_' + E.GOAL[id].sym; if (left[b] > 0) { bonus[id] = b; left[b]--; } });
      return { type: 'reveal', hold: [], detour, bonus };
    }
    if (g.phase === 'event') return g.event.pid === pid ? eventMove(g, p) : null;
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
    const opts = E.moves(g.site, false, g.blockers).map(m => ({ m, v: want(p, m.dest, g) + routePull(g, p, m), cap: E.capacity(p, m.type) }));
    const base = high ? want(p, high.dest, g) : 0, min = Math.max(high ? high.amount + 1 : 0, 0);
    const ok = opts.filter(o => o.cap >= Math.max(min, o.m.type === 'air' ? 1 : 0)).map(o => ({ ...o, v: o.v - goldCost(p, o.m, Math.max(min, o.m.type === 'air' ? 1 : 0)) }))
      .filter(o => o.v > -Infinity).sort((a, b) => b.v - a.v + (Math.random() - 0.5) * 0.1);
    if (!high) { const o = ok.find(o => o.m.type !== 'air') || ok[0]; return { type: 'bid', path: o.m.path, dest: o.m.dest, amount: Math.min(o.cap, Math.max(o.m.type === 'air' ? 1 : 0, Math.floor((o.v - 1) * CFG.open))) }; }
    const hex = hexMove(g, p, high.pid, base); if (hex) return hex;
    const o = ok[0];
    if (!o) return { type: 'pass' };
    const gain = o.v - base;
    if (gain <= 0.5 || min > gain * CFG.greed + 1) return { type: 'pass' };
    const amt = Math.max(min, o.m.type === 'air' ? 1 : 0);
    return { type: 'bid', path: o.m.path, dest: o.m.dest, amount: amt, finalWord: p.hand.final > 0 && amt >= E.FINAL_MIN && o.v >= 5 };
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
    const routes = E.moves(g.site, false, g.blockers).map(m => {
      const info = E.commitInfo(g, p.id, m.path, m.dest);
      return { m, v: want(p, m.dest, g) + routePull(g, p, m), pot: info.target, info };
    });
    if (firstOpen) { // the leader opens; 0 is allowed (not by air)
      const o = routes.filter(r => r.m.type !== 'air').sort((a, b) => b.v - a.v + (Math.random() - 0.5) * 0.1)[0];
      let amount = Math.min(o.info.max, Math.max(0, Math.floor((o.v - 1) * CFG.open)));
      while (amount > 0 && goldCost(p, o.m, amount) > 0) amount--;   // don't burn gold on an opening bid
      return { type: 'commit', path: o.m.path, dest: o.m.dest, amount };
    }
    const vLead = lead ? want(p, lead.dest, g) + routePull(g, p, lead) : 0;
    // what it takes for a route's pot to lead: strictly more than the leader (ties go to the older pot)
    const need = r => { if (!lead || (r.pot && r.pot === lead)) return 0; return lead.total + 1 - (r.pot ? r.pot.total : 0); };
    const leadBacker = lead && lead.contribs.slice().sort((a, b) => b.amount - a.amount)[0].pid;
    const hex = hexMove(g, p, leadBacker, vLead); if (hex) return hex;
    // already in a pot: top it up if it lost the lead and it's worth it; otherwise stay
    if (cur && cur.contribs.some(c => c.pid === p.id && c.amount > 0)) {
      const r = routes.find(r => r.pot === cur);
      if (cur === lead) return { type: 'pass' };
      const gap = need(r), gain = r.v - vLead, have = r.info.carried;
      if (gap > 0 && gap <= r.info.max && have + gap + goldCost(p, r.m, have + gap) <= gain * CFG.greed + 1) return commit(p, r, gap);
      // sole contributor of a hopeless pot: switch to backing a better pot we can afford
      if (cur.contribs.length === 1) {
        const alt = routes.filter(x => x !== r && x.pot && x.v > r.v + 1 && x.info.max >= 0).sort((a, b) => b.v - a.v)[0];
        if (alt) { const extra = Math.max(0, need(alt) - have); if (have + extra >= 1 && extra <= alt.info.max) return commit(p, alt, extra); }
      }
      return { type: 'pass' };
    }
    // free agent: the best route for us (an existing pot or a new one)
    const cands = routes.map(r => { const gap = Math.max(1, need(r)); return { r, gap, gain: r.v - vLead - goldCost(p, r.m, gap) }; })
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
    if (c && c.r.info.max >= 1 && goldCost(p, c.r.m, 1) === 0 && Math.random() < CFG.smallPot) return commit(p, c.r, 1);
    return { type: 'pass' };
  }
  function commit(p, r, amount) {
    const total = (r.pot ? r.pot.total : 0) + amount + (r.info.switching ? r.info.carried : 0);
    return { type: 'commit', path: r.m.path, dest: r.m.dest, amount, finalWord: p.hand.final > 0 && total >= E.FINAL_MIN && r.v >= 5 };
  }
  // ---- events ----
  function eventMove(g, p) {
    const ev = g.event, others = g.players.filter(q => q !== p);
    const most = f => others.slice().sort((a, b) => f(b) - f(a))[0];
    switch (ev.card) {
      case 'monkeys': return { type: 'event', target: most(q => E.handSize(q.hand)).id };
      case 'trader': return { type: 'event', target: most(q => q.treasures.length).id };
      case 'landbeast': case 'seabeast': {
        // block the path from the expedition's site that leads where we'd hate to go (else any of that kind)
        const ids = ev.card === 'landbeast' ? E.landPaths() : E.waterPaths();
        const near = E.moves(g.site, true).filter(m => ids.includes(m.path)).sort((a, b) => want(p, a.dest, g) - want(p, b.dest, g));
        return { type: 'event', path: near.length ? near[0].path : ids[Math.floor(Math.random() * ids.length)] };
      }
      case 'oldmap': return { type: 'event', keep: ev.options.slice().sort((a, b) => E.GOAL[b].value - E.GOAL[a].value)[0] };
      case 'fate': return { type: 'event', swap: !p.destiny || E.destinyScore(g, ev.destiny, p.hand) > E.destinyScore(g, p.destiny, p.hand) + 2 };
      case 'cursegiver': return { type: 'event', targets: others.slice().sort((a, b) => E.score(g, b) - E.score(g, a)).slice(0, 2).map(q => q.id) };
      case 'panda': return { type: 'event', targets: others.slice().sort((a, b) => E.handSize(b.hand) - E.handSize(a.hand)).slice(0, 2).map(q => q.id) };
      case 'storm': { const c = bestCard(g, p); const slot = c && c.slot !== undefined ? c.slot : g.row.findIndex(Boolean); return { type: 'event', slot }; }
    }
    return null;
  }
  return { next, actor, actors, CFG };
})();
if (typeof module !== 'undefined') module.exports = Bot;
