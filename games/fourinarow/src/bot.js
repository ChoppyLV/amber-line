// Four in a Row bot: negamax with alpha-beta (Bot.CFG.depth plies), centre columns first, scoring every window of
// four by how many of its squares each colour holds. Wins at once, blocks immediate threats.
// Used by ?sandbox, lobby bots and the tests.
const Bot = (function () {
  'use strict';
  const E = typeof Engine !== 'undefined' ? Engine : require('./engine.js');
  const CFG = { depth: 6 };
  const W = E.W, H = E.H, ORDER = [3, 2, 4, 1, 5, 0, 6];
  const WINDOWS = [];
  for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) for (const [dx, dy] of [[1, 0], [0, 1], [1, 1], [1, -1]]) {
    const w = []; for (let k = 0; k < 4; k++) { const xx = x + dx * k, yy = y + dy * k; if (xx < 0 || yy < 0 || xx >= W || yy >= H) break; w.push(yy * W + xx); }
    if (w.length === 4) WINDOWS.push(w);
  }
  const opp = c => c === 'r' ? 'y' : 'r';
  function evaluate(cells, c) {
    const o = opp(c); let v = 0;
    for (const w of WINDOWS) {
      let a = 0, b = 0; for (const i of w) { if (cells[i] === c) a++; else if (cells[i] === o) b++; }
      if (a && !b) v += a === 3 ? 6 : a === 2 ? 2 : 0.2;
      else if (b && !a) v -= b === 3 ? 7 : b === 2 ? 2 : 0.2;
    }
    return v;
  }
  function negamax(cells, c, depth, alpha, beta) {
    const cols = ORDER.filter(x => E.landing(cells, x) >= 0);
    if (!cols.length) return 0;
    if (!depth) return evaluate(cells, c);
    let best = -1e9;
    for (const x of cols) {
      const r = E.drop(cells, x, c);
      const v = E.winLine(r.cells, r.at) ? 1000 + depth : -negamax(r.cells, opp(c), depth - 1, -beta, -alpha);
      if (v > best) best = v; if (v > alpha) alpha = v; if (alpha >= beta) break;
    }
    return best;
  }
  function next(g, pid) {
    if (!E.actors(g).includes(pid)) return null;
    const c = g.turn; let best = null, bv = -1e9;
    for (const x of ORDER) {
      const r = E.drop(g.cells, x, c); if (!r) continue;
      const v = (E.winLine(r.cells, r.at) ? 1e6 : -negamax(r.cells, opp(c), CFG.depth - 1, -1e9, 1e9)) + Math.random() * 0.5;
      if (v > bv) { bv = v; best = x; }
    }
    return { type: 'drop', col: best };
  }
  return { next, CFG };
})();
if (typeof module !== 'undefined') module.exports = Bot;
