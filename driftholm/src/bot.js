// Very simple bot: used by tests/test.js and the ?sandbox practice mode. Returns the next action for pid, or null.
const Bot = (function () {
  const E = (typeof Engine !== 'undefined') ? Engine : require('./engine.js');
  const PIPS = { 2: 1, 3: 2, 4: 3, 5: 4, 6: 5, 8: 5, 9: 4, 10: 3, 11: 2, 12: 1 };
  const pick = a => a[Math.floor(Math.random() * a.length)];
  function spotValue(g, v) {
    return E.GEO.verts[v].hexes.reduce((s, hi) => s + (PIPS[g.board.hexes[hi].num] || 0), 0) + Math.random();
  }
  function best(g, vs) { return vs.slice().sort((a, b) => spotValue(g, b) - spotValue(g, a))[0]; }

  function next(g, pid) {
    const p = g.players.find(p => p.id === pid);
    if (g.phase === 'setup') {
      if (g.players[g.turn].id !== pid) return null;
      const need = E.needsSetup(g);
      if (need === 'hamlet') return { type: 'placeHamlet', v: best(g, E.legal(g, pid, 'hamlet')) };
      return { type: 'placeTrail', e: pick(E.legal(g, pid, 'trail')) };
    }
    if (g.phase !== 'play' || g.players[g.turn].id !== pid) return null;
    if (!g.rolled) return { type: 'roll' };
    const towns = E.legal(g, pid, 'town');
    if (p.left.town && towns.length && E.canPay(p, E.COST.town)) return { type: 'upgrade', v: best(g, towns) };
    const ham = E.legal(g, pid, 'hamlet');
    if (p.left.hamlet && ham.length && E.canPay(p, E.COST.hamlet)) return { type: 'placeHamlet', v: best(g, ham) };
    const tr = E.legal(g, pid, 'trail');
    if (p.left.trail && tr.length && E.canPay(p, E.COST.trail) && (!ham.length || Math.random() < 0.3)) return { type: 'placeTrail', e: pick(tr) };
    // trade surplus towards the next goal
    const goal = p.left.town && towns.length ? E.COST.town : p.left.hamlet && ham.length ? E.COST.hamlet : p.left.trail && tr.length ? E.COST.trail : null;
    if (goal) {
      const lack = E.RES.filter(r => (p.res[r] || 0) < (goal[r] || 0) && g.bank[r] > 0);
      const give = E.RES.find(r => p.res[r] - (goal[r] || 0) >= E.tradeRate(g, p, r));
      if (lack.length && give) return { type: 'bankTrade', give, get: lack[0] };
    }
    return { type: 'endTurn' };
  }
  return { next };
})();
if (typeof module !== 'undefined') module.exports = Bot;
