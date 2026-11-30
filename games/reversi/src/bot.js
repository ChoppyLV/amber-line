// Reversi bot: alpha-beta search (Bot.CFG.depth plies) on square weights (corners good, squares next to empty
// corners bad), mobility and, at the end, the disc count. Used by ?sandbox, lobby bots and the tests.
const Bot = (function () {
  'use strict';
  const E = typeof Engine !== 'undefined' ? Engine : require('./engine.js');
  const CFG = { depth: 3 };
  const W = [
    100, -20, 10, 5, 5, 10, -20, 100, -20, -50, -2, -2, -2, -2, -50, -20, 10, -2, 1, 1, 1, 1, -2, 10, 5, -2, 1, 0, 0, 1, -2, 5,
    5, -2, 1, 0, 0, 1, -2, 5, 10, -2, 1, 1, 1, 1, -2, 10, -20, -50, -2, -2, -2, -2, -50, -20, 100, -20, 10, 5, 5, 10, -20, 100];
  const opp = c => c === 'b' ? 'w' : 'b';
  function evaluate(cells, c) {
    const o = opp(c), mc = E.moves(cells, c).length, mo = E.moves(cells, o).length;
    if (!mc && !mo) { const d = E.count(cells, c) - E.count(cells, o); return d > 0 ? 10000 + d : d < 0 ? -10000 + d : 0; }
    let v = 0; for (let i = 0; i < 64; i++) if (cells[i] === c) v += W[i]; else if (cells[i] === o) v -= W[i];
    return v + 5 * (mc - mo);
  }
  function search(cells, turn, me, depth, alpha, beta) {
    const ms = E.moves(cells, turn);
    if (!depth) return evaluate(cells, me);
    if (!ms.length) { if (!E.moves(cells, opp(turn)).length) return evaluate(cells, me); return search(cells, opp(turn), me, depth - 1, alpha, beta); }
    let best = turn === me ? -1e9 : 1e9;
    for (const m of ms) {
      const v = search(E.apply(cells, m, turn), opp(turn), me, depth - 1, alpha, beta);
      if (turn === me) { if (v > best) best = v; if (v > alpha) alpha = v; } else { if (v < best) best = v; if (v < beta) beta = v; }
      if (alpha >= beta) break;
    }
    return best;
  }
  function next(g, pid) {
    if (!E.actors(g).includes(pid)) return null;
    const c = g.turn; let best = null, bv = -1e9;
    for (const m of E.moves(g.cells, c)) { const v = search(E.apply(g.cells, m, c), opp(c), c, CFG.depth - 1, -1e9, 1e9) + Math.random(); if (v > bv) { bv = v; best = m; } }
    return { type: 'play', at: best };
  }
  return { next, CFG };
})();
if (typeof module !== 'undefined') module.exports = Bot;
