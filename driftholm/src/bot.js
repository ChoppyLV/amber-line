// Very simple bot: used by tests/test.js and the ?sandbox practice mode. Returns the next action for pid, or null.
const Bot = (function () {
  const E = (typeof Engine !== 'undefined') ? Engine : require('./engine.js');
  const PIPS = { 2: 1, 3: 2, 4: 3, 5: 4, 6: 5, 8: 5, 9: 4, 10: 3, 11: 2, 12: 1 };
  const pick = a => a[Math.floor(Math.random() * a.length)];
  function spotValue(g, v) {
    return E.GEO.verts[v].hexes.reduce((s, hi) => s + (PIPS[g.board.hexes[hi].num] || 0), 0) + Math.random();
  }
  function best(g, vs) { return vs.slice().sort((a, b) => spotValue(g, b) - spotValue(g, a))[0]; }

  // Who has to act next: players owing a discard, then players who haven't answered a trade offer, then the current player.
  function actor(g) {
    if (g.phase === 'play' && g.discard) return Object.keys(g.discard)[0];
    if (g.phase === 'play' && g.offer) { const q = g.players.find(q => q.id !== g.offer.from && !g.offer.replies[q.id]); if (q) return q.id; }
    return g.players[g.turn].id;
  }

  function goalOf(g, p) {
    const towns = E.legal(g, p.id, 'town'), ham = E.legal(g, p.id, 'hamlet'), tr = E.legal(g, p.id, 'trail');
    const goal = p.left.town && towns.length ? E.COST.town : p.left.hamlet && ham.length ? E.COST.hamlet : p.left.trail && tr.length ? E.COST.trail : null;
    return { towns, ham, tr, goal };
  }

  function next(g, pid) {
    const p = g.players.find(p => p.id === pid);
    if (g.phase === 'setup') {
      if (g.players[g.turn].id !== pid) return null;
      const need = E.needsSetup(g);
      if (need === 'hamlet') return { type: 'placeHamlet', v: best(g, E.legal(g, pid, 'hamlet')) };
      return { type: 'placeTrail', e: pick(E.legal(g, pid, 'trail')) };
    }
    if (g.phase !== 'play') return null;
    if (g.discard && g.discard[pid]) { // drop from the biggest piles
      const res = {}, left = { ...p.res };
      for (let n = g.discard[pid]; n > 0; n--) { const r = E.RES.slice().sort((a, b) => left[b] - left[a])[0]; left[r]--; res[r] = (res[r] || 0) + 1; }
      return { type: 'discard', res };
    }
    const o = g.offer;
    if (o && o.from !== pid && !o.replies[pid]) { // answer offers: accept fair-or-better deals we can pay, half the time
      const ok = E.canPay(p, o.want) && E.total(o.give) >= E.total(o.want) && Math.random() < 0.5;
      return { type: 'replyTrade', id: o.id, accept: ok };
    }
    if (g.players[g.turn].id !== pid || g.discard) return null;
    const can = d => !g.devPlayed && !g.freeTrails && !g.mustRob && p.dev[d] - p.newDev[d] > 0;
    if (!g.rolled && !g.mustRob && !g.freeTrails) {
      // play a guard first if the raiders sit on one of our tiles
      const hurt = E.GEO.hexes[g.board.robber].verts.some(v => g.buildings[v] && g.buildings[v].owner === pid);
      if (can('guard') && hurt) return { type: 'playCharter', card: 'guard' };
      return { type: 'roll' };
    }
    if (g.mustRob) { // hit the tile that hurts opponents most and doesn't touch us
      let bestH = -1, bestS = -1;
      E.GEO.hexes.forEach((h, hi) => {
        if (hi === g.board.robber) return;
        let s = Math.random();
        h.verts.forEach(v => { const b = g.buildings[v]; if (b) s += (b.owner === pid ? -10 : (b.type === 'town' ? 2 : 1)) * (PIPS[g.board.hexes[hi].num] || 0); });
        if (s > bestS) { bestS = s; bestH = hi; }
      });
      return { type: 'moveRobber', hex: bestH, victim: pick(E.robVictims(g, pid, bestH)) };
    }
    if (g.freeTrails) return { type: 'placeTrail', e: pick(E.legal(g, pid, 'trail')) };
    if (o && o.from === pid) { // our own offer: take the first accepter, or withdraw once everyone answered
      const acc = Object.keys(o.replies).find(id => o.replies[id] === 'accept');
      if (acc) return { type: 'confirmTrade', with: acc };
      if (g.players.every(q => q.id === pid || o.replies[q.id])) return { type: 'cancelTrade' };
      return null;
    }
    const { towns, ham, tr, goal } = goalOf(g, p);
    if (p.left.town && towns.length && E.canPay(p, E.COST.town)) return { type: 'upgrade', v: best(g, towns) };
    if (p.left.hamlet && ham.length && E.canPay(p, E.COST.hamlet)) return { type: 'placeHamlet', v: best(g, ham) };
    if (p.left.trail && tr.length && E.canPay(p, E.COST.trail) && (!ham.length || Math.random() < 0.3)) return { type: 'placeTrail', e: pick(tr) };
    // charters: play one if useful, buy one with spare cards
    if (can('causeway') && p.left.trail && tr.length) return { type: 'playCharter', card: 'causeway' };
    if (can('guard') && Math.random() < 0.3) return { type: 'playCharter', card: 'guard' };
    if (goal && can('bounty')) {
      const need = E.RES.filter(r => (p.res[r] || 0) < (goal[r] || 0) && g.bank[r] > 0);
      const take = [need[0] || pick(E.RES.filter(r => g.bank[r] > 1)), need[1] || need[0] || pick(E.RES.filter(r => g.bank[r] > 1))];
      if (take[0] && take[1] && (take[0] !== take[1] || g.bank[take[0]] > 1)) return { type: 'playCharter', card: 'bounty', res: take };
    }
    if (can('embargo')) {
      const r = E.RES.slice().sort((a, b) => g.players.reduce((s, q) => s + (q.id === pid ? 0 : q.res[b]), 0) - g.players.reduce((s, q) => s + (q.id === pid ? 0 : q.res[a]), 0))[0];
      return { type: 'playCharter', card: 'embargo', res: r };
    }
    if (g.devDeck.length && E.canPay(p, E.COST.charter) && (!goal || Math.random() < 0.5)) return { type: 'buyCharter' };
    if (goal) {
      const lack = E.RES.filter(r => (p.res[r] || 0) < (goal[r] || 0));
      const spare = E.RES.filter(r => p.res[r] > (goal[r] || 0));
      // one offer per turn to the other players: 1 spare card for 1 missing card
      if (lack.length && spare.length && !g.turnOffers) return { type: 'offerTrade', give: { [pick(spare)]: 1 }, want: { [lack[0]]: 1 } };
      const bankLack = lack.filter(r => g.bank[r] > 0);
      const give = E.RES.find(r => p.res[r] - (goal[r] || 0) >= E.tradeRate(g, p, r));
      if (bankLack.length && give) return { type: 'bankTrade', give, get: bankLack[0] };
    }
    return { type: 'endTurn' };
  }
  return { next, actor };
})();
if (typeof module !== 'undefined') module.exports = Bot;
