// Go bot: a light tactical player. Never fills its own eyes or plays self-atari (unless it captures); likes
// captures, saving its groups in atari, putting enemy groups in atari, and moves near stones / on good points;
// passes when nothing sensible is left. Accepts the score at once. Used by ?sandbox, lobby bots and the tests.
const Bot = (function () {
  'use strict';
  const E = typeof Engine !== 'undefined' ? Engine : require('./engine.js');
  const Bd = typeof Board !== 'undefined' ? Board : require('../../../shared/board.js');
  const opp = c => c === 'b' ? 'w' : 'b';
  // an empty point whose neighbours are all mine (an eye: never fill it)
  function eye(cells, n, i, c) { return Bd.neighbours(i, n, n).every(j => cells[j] === c); }
  function next(g, pid) {
    if (!E.actors(g).includes(pid)) return null;
    if (g.phase === 'score') return { type: 'accept' };
    const n = g.n, c = g.turn, o = opp(c), cells = g.cells;
    let best = null, bv = -1e9;
    for (let i = 0; i < n * n; i++) {
      if (cells[i] || eye(cells, n, i, c)) continue;
      const r = E.play(cells, n, i, c, g.prev);
      if (typeof r === 'string') continue;
      const libs = Bd.group(r.cells, i, n, n).liberties.size;
      if (libs === 1 && !r.captured) continue;                       // self-atari
      let v = r.captured * 12 + Math.random() * 2;
      for (const j of Bd.neighbours(i, n, n)) {
        if (cells[j] === c && Bd.group(cells, j, n, n).liberties.size === 1) v += 9;     // saves a group in atari
        if (r.cells[j] === o && Bd.group(r.cells, j, n, n).liberties.size === 1) v += 4;  // atari
        if (cells[j]) v += 0.6;
      }
      if (libs === 2) v -= 1.5;
      const [x, y] = Bd.xy(i, n), edge = Math.min(x, y, n - 1 - x, n - 1 - y);
      v += edge === 0 ? -1.5 : edge === 1 ? 0 : edge === 2 || edge === 3 ? 1 : 0.4;
      if (v > bv) { bv = v; best = i; }
    }
    return best === null ? { type: 'pass' } : { type: 'play', at: best };
  }
  return { next };
})();
if (typeof module !== 'undefined') module.exports = Bot;
