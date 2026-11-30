// Backgammon bot: scores every legal way to play the roll (race, hits, made points, home board, blots in range
// of the opponent) and plays the best one step by step. Doubles when well ahead in the race, takes unless far
// behind. Used by ?sandbox, lobby bots and the tests.
const Bot = (function () {
  'use strict';
  const E = typeof Engine !== 'undefined' ? Engine : require('./engine.js');
  const opp = c => c === 'w' ? 'b' : 'w';
  const own = (pts, p, c) => c === 'w' ? pts[p] > 0 : pts[p] < 0;
  // pip count of colour c in state s
  function pip(s, c) { let n = s.bar[c] * 25; for (let p = 1; p <= 24; p++) if (own(s.pts, p, c)) n += Math.abs(s.pts[p]) * (c === 'w' ? p : 25 - p); return n; }
  function evaluate(s, c) {
    const o = opp(c);
    let v = (pip(s, o) - pip(s, c)) * 0.12 + s.off[c] * 0.6 + s.bar[o] * 3;
    // made points (2+) — more in the home board; blots — worse when an enemy checker is 1–6 pips away (or on the bar)
    let contact = false;
    for (let p = 1; p <= 24; p++) {
      const n = Math.abs(s.pts[p]);
      if (!own(s.pts, p, c) || !n) continue;
      const homeSide = c === 'w' ? p <= 6 : p >= 19;
      if (n >= 2) v += homeSide ? 1.4 : 0.6;
      else {
        let shots = 0;
        for (let q = 1; q <= 24; q++) if (own(s.pts, q, o)) { const d = (o === 'w' ? q - p : p - q); if (d >= 1 && d <= 6) shots++; if (d > 0) contact = true; }
        if (s.bar[o]) shots++;
        v -= shots ? 1.2 + 0.4 * shots + (homeSide ? 0 : 0.5) : 0.2;
      }
    }
    return v;
  }
  function next(g, pid) {
    if (!E.actors(g).includes(pid)) return null;
    const me = g.players.findIndex(p => p.id === pid), c = me === g.white ? 'w' : 'b';
    if (g.offered) {
      const lead = (E.pip(g, c) - E.pip(g, opp(c))) / Math.max(1, E.pip(g, opp(c)));
      return { type: lead > 0.22 ? 'drop' : 'take' };
    }
    if (!g.dice.length) {
      if (g.options.cube === 'on' && (!g.cube.owner || g.cube.owner === c) && g.cube.value < 64) {
        const lead = (E.pip(g, opp(c)) - E.pip(g, c)) / Math.max(1, E.pip(g, c));
        if (lead > 0.12 && Math.random() < 0.6) return { type: 'double' };
      }
      return { type: 'roll' };
    }
    // the remaining part of every legal sequence that matches what was played
    const k = g.played.length, same = (a, b) => a.from === b.from && a.to === b.to && a.die === b.die;
    let best = null, bv = -1e9;
    const seen = new Set();
    for (const q of g.seqs) {
      if (q.length <= k || !g.played.every((m, j) => same(m, q[j]))) continue;
      const s = { pts: g.pts.slice(), bar: { ...g.bar }, off: { ...g.off } };
      q.slice(k).forEach(m => E.applyStep(s, c, m));
      const key = s.pts.join(',') + s.bar.w + s.bar.b + s.off.w + s.off.b + '|' + q[k].from + '>' + q[k].to;
      if (seen.has(key)) continue; seen.add(key);
      const v = evaluate(s, c) + Math.random() * 0.01;
      if (v > bv) { bv = v; best = q[k]; }
    }
    return { type: 'move', from: best.from, to: best.to, die: best.die };
  }
  return { next, evaluate };
})();
if (typeof module !== 'undefined') module.exports = Bot;
