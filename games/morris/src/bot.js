// Nine Men's Morris bot: a two-ply search over full moves (a step plus the removal a mill earns), scoring men,
// mills, open two-in-a-rows and mobility. Used by ?sandbox, lobby bots and the tests.
const Bot = (function () {
  'use strict';
  const E = typeof Engine !== 'undefined' ? Engine : require('./engine.js');
  const opp = c => c === 'w' ? 'b' : 'w';
  const CFG = { mobility: true };   // the tests switch mobility off, for speed
  const clone = s => ({ cells: s.cells.slice(), hand: { ...s.hand }, options: s.options });
  // every full move for c: [{ step, remove }]
  function fullMoves(s, c) {
    const out = [];
    for (const st of E.steps(s, c)) {
      const ns = clone(s), at = E.applyStep(ns, c, st);
      if (E.makesMill(ns.cells, at)) E.removable(ns.cells, c).forEach(r => out.push({ step: st, remove: r }));
      else out.push({ step: st, remove: null });
    }
    return out;
  }
  function apply(s, c, m) { const ns = clone(s); E.applyStep(ns, c, m.step); if (m.remove !== null) ns.cells[m.remove] = null; return ns; }
  function evaluate(s, c) {
    const o = opp(c); let v = 0;
    const men = x => s.hand[x] + s.cells.filter(y => y === x).length;
    v += (men(c) - men(o)) * 10;
    for (const m of E.MILLS) {
      const mine = m.filter(i => s.cells[i] === c).length, theirs = m.filter(i => s.cells[i] === o).length;
      if (mine === 3) v += 2; if (theirs === 3) v -= 2;
      if (mine === 2 && !theirs) v += 1.5; if (theirs === 2 && !mine) v -= 1.8;
    }
    if (CFG.mobility && !s.hand[c] && !s.hand[o]) v += (E.steps(s, c).length - E.steps(s, o).length) * 0.2;
    if (men(o) < 3) v += 1000; if (men(c) < 3) v -= 1000;
    return v;
  }
  function next(g, pid) {
    if (!E.actors(g).includes(pid)) return null;
    const c = g.turn, o = opp(c), s = clone(g);
    if (g.removing) {   // pick the removal that leaves the best position
      let best = null, bv = -1e9;
      for (const r of E.removable(g.cells, c)) { const ns = clone(s); ns.cells[r] = null; const v = evaluate(ns, c) + Math.random() * 0.1; if (v > bv) { bv = v; best = r; } }
      return { type: 'remove', at: best };
    }
    let best = null, bv = -1e9;
    for (const m of fullMoves(s, c)) {
      const ns = apply(s, c, m);
      let worst = 1e9;
      const replies = fullMoves(ns, o);
      if (!replies.length) worst = 1000;
      for (const r of replies) { const v = evaluate(apply(ns, o, r), c); if (v < worst) worst = v; }
      const v = worst + Math.random() * 0.3;
      if (v > bv) { bv = v; best = m; }
    }
    return Object.assign({ type: best.step.type }, best.step.type === 'place' ? { at: best.step.at } : { from: best.step.from, to: best.step.to });
  }
  return { next, evaluate, fullMoves, CFG };
})();
if (typeof module !== 'undefined') module.exports = Bot;
