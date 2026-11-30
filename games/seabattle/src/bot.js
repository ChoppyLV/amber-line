// Sea Battle bot: random fleet; hunt on a checkerboard pattern, and once it hits, finish that ship off along
// its line. Only looks at its own shots (never at the enemy fleet). Used by ?sandbox, lobby bots and the tests.
const Bot = (function () {
  'use strict';
  const E = typeof Engine !== 'undefined' ? Engine : require('./engine.js');
  const Bd = typeof Board !== 'undefined' ? Board : require('../../../shared/board.js');
  const N = E.N;
  function next(g, pid) {
    if (!E.actors(g).includes(pid)) return null;
    if (g.phase === 'place') return { type: 'random' };
    const shots = g.shots[g.turn], free = i => !shots[i];
    const hits = Object.keys(shots).map(Number).filter(i => shots[i] === 'hit');   // hit but not sunk yet
    if (hits.length) {
      let cand = [];
      if (hits.length >= 2) {   // a line: extend at either end
        const [x0, y0] = Bd.xy(hits[0], N), [x1, y1] = Bd.xy(hits[1], N), horiz = y0 === y1;
        const line = hits.filter(i => horiz ? Bd.xy(i, N)[1] === y0 : Bd.xy(i, N)[0] === x0).sort((a, b) => a - b);
        const step = horiz ? 1 : N, a = line[0] - step, b = line[line.length - 1] + step;
        const ok = (i, ref) => i >= 0 && i < N * N && free(i) && (horiz ? Bd.xy(i, N)[1] === Bd.xy(ref, N)[1] : true);
        if (ok(a, line[0])) cand.push(a); if (ok(b, line[line.length - 1])) cand.push(b);
      }
      if (!cand.length) cand = [].concat(...hits.map(h => Bd.neighbours(h, N, N).filter(free)));
      if (cand.length) return { type: 'shoot', at: cand[Math.floor(Math.random() * cand.length)] };
    }
    let pool = [];
    for (let i = 0; i < N * N; i++) { const [x, y] = Bd.xy(i, N); if (free(i) && (x + y) % 2 === 0) pool.push(i); }
    if (!pool.length) for (let i = 0; i < N * N; i++) if (free(i)) pool.push(i);
    return { type: 'shoot', at: pool[Math.floor(Math.random() * pool.length)] };
  }
  return { next };
})();
if (typeof module !== 'undefined') module.exports = Bot;
