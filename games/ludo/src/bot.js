// Ludo bot: captures when it can, brings pawns out, runs pawns into the home lane, moves pawns out of danger
// (an opponent 1–6 squares behind) and avoids stopping in front of opponents. Used by ?sandbox, lobby bots, tests.
const Bot = (function () {
  'use strict';
  const E = typeof Engine !== 'undefined' ? Engine : require('./engine.js');
  // how many opponent pawns could reach absolute square a with one roll
  function threat(g, pi, a) {
    let n = 0;
    g.players.forEach((q, qi) => { if (qi === pi) return; q.pawns.forEach(rel => {
      if (rel >= 0 && rel < E.TRACK) { const d = (a - E.abs(q.colour, rel) + E.TRACK) % E.TRACK; if (d >= 1 && d <= 6) n++; }
      else if (rel === -1 && a === E.abs(q.colour, 0)) n += 0.5;   // could come out onto its start square
    }); });
    return n;
  }
  function next(g, pid) {
    if (!E.actors(g).includes(pid)) return null;
    if (!g.rolled) return { type: 'roll' };
    const pi = g.players.findIndex(p => p.id === pid), p = g.players[pi];
    const score = m => {
      let s = m.to - Math.max(m.from, 0) + Math.random();
      if (m.capture) s += 60 + g.players[m.capture.pi].pawns[m.capture.k];
      if (m.from === -1) s += 35;
      if (m.to >= E.TRACK && m.from < E.TRACK) s += 30;
      if (m.from >= 0 && m.from < E.TRACK) s += 15 * threat(g, pi, E.abs(p.colour, m.from));
      if (m.to < E.TRACK) s -= 18 * threat(g, pi, E.abs(p.colour, m.to));
      return s;
    };
    const best = g.moves.slice().sort((a, b) => score(b) - score(a))[0];
    return { type: 'move', pawn: best.k };
  }
  return { next };
})();
if (typeof module !== 'undefined') module.exports = Bot;
