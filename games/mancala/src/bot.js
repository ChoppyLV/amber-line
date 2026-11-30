// Kalah bot: alpha-beta search (Bot.CFG.depth plies; an extra turn keeps the same player to move) on the store
// difference. Used by ?sandbox, lobby bots and the tests.
const Bot = (function () {
  'use strict';
  const E = typeof Engine !== 'undefined' ? Engine : require('./engine.js');
  const CFG = { depth: 6 };
  const evalFor = (b, s) => b[E.STORE[s]] - b[E.STORE[1 - s]];
  function search(b, s, me, depth, alpha, beta) {
    const ms = E.moves(b, s);
    if (!depth || !ms.length) return evalFor(b, me);
    let best = s === me ? -1e9 : 1e9;
    for (const p of ms) {
      const r = E.sow(b, s, p);
      const v = r.ended ? evalFor(r.board, me) * 10 : search(r.board, r.again ? s : 1 - s, me, depth - 1, alpha, beta);
      if (s === me) { if (v > best) best = v; if (v > alpha) alpha = v; } else { if (v < best) best = v; if (v < beta) beta = v; }
      if (alpha >= beta) break;
    }
    return best;
  }
  function next(g, pid) {
    if (!E.actors(g).includes(pid)) return null;
    const s = g.turn;
    let best = null, bv = -1e9;
    for (const p of E.moves(g.board, s)) {
      const r = E.sow(g.board, s, p);
      const v = (r.ended ? evalFor(r.board, s) * 10 : search(r.board, r.again ? s : 1 - s, s, CFG.depth - 1, -1e9, 1e9)) + Math.random() * 0.3;
      if (v > bv) { bv = v; best = p; }
    }
    return { type: 'sow', pit: best };
  }
  return { next, CFG };
})();
if (typeof module !== 'undefined') module.exports = Bot;
