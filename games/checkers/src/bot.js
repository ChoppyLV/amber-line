// Russian checkers bot: a short look-ahead (negamax with alpha-beta, Bot.CFG.depth plies) over the legal moves,
// scoring material (king = 2.5 men), advancement and the centre. Used by ?sandbox, lobby bots and the tests.
const Bot = (function () {
  'use strict';
  const E = typeof Engine !== 'undefined' ? Engine : require('./engine.js');
  const CFG = { depth: 3 };
  const N = E.N;
  function evaluate(cells, c) {
    let s = 0;
    for (let i = 0; i < N * N; i++) {
      const v = cells[i]; if (!v) continue;
      const y = Math.floor(i / N), x = i % N, mine = E.side(v) === c ? 1 : -1;
      let val = E.isKing(v) ? 2.5 : 1 + 0.04 * (E.side(v) === 'w' ? 7 - y : y);
      if (x >= 2 && x <= 5 && y >= 2 && y <= 5) val += 0.05;
      s += mine * val;
    }
    return s;
  }
  function negamax(cells, c, depth, alpha, beta) {
    const ms = E.legalMoves(cells, c);
    if (!ms.length) return -100;
    if (depth === 0) return evaluate(cells, c);
    const o = c === 'w' ? 'b' : 'w';
    let best = -1e9;
    for (const m of ms) {
      const nc = cells.slice(); E.apply(nc, m);
      const v = -negamax(nc, o, depth - 1, -beta, -alpha);
      if (v > best) best = v;
      if (v > alpha) alpha = v;
      if (alpha >= beta) break;
    }
    return best;
  }
  function next(g, pid) {
    if (!E.actors(g).includes(pid)) return null;
    const c = g.turn, o = c === 'w' ? 'b' : 'w';
    let best = null, bv = -1e9;
    for (const m of g.moves) {
      const nc = g.cells.slice(); E.apply(nc, m);
      const v = -negamax(nc, o, CFG.depth - 1, -1e9, 1e9) + Math.random() * 0.05;
      if (v > bv) { bv = v; best = m; }
    }
    return { type: 'move', path: best.path };
  }
  return { next, evaluate, CFG };
})();
if (typeof module !== 'undefined') module.exports = Bot;
