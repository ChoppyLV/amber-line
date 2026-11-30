// Hearts bot: passes the Q♠/high spades and high hearts, ducks under the winning card when it can,
// takes harmless tricks with high cards when last, dumps the Q♠ and high hearts when void.
// Used by ?sandbox, lobby bots and the tests.
const Bot = (function () {
  'use strict';
  const E = typeof Engine !== 'undefined' ? Engine : require('./engine.js');
  const K = typeof Cards !== 'undefined' ? Cards : require('../../../shared/cards.js');
  const v = K.value;
  const danger = (c, hand) => c === 'QS' ? 100 : (c === 'AS' || c === 'KS') && !hand.includes('QS') ? 70 : c[1] === 'H' ? 20 + v(c) : v(c) + (hand.filter(x => x[1] === c[1]).length <= 2 ? 6 : 0);
  function next(g, pid) {
    if (!E.actors(g).includes(pid)) return null;
    const i = g.players.findIndex(p => p.id === pid), p = g.players[i];
    if (g.phase === 'pass') return { type: 'pass', cards: p.hand.slice().sort((a, b) => danger(b, p.hand) - danger(a, p.hand)).slice(0, 3) };
    const ok = E.legal(g, p.hand), byV = ok.slice().sort((a, b) => v(a) - v(b));
    const qsOut = !g.players.some(q => q.won.includes('QS'));
    if (!g.trick.length) {   // lead: lowest card, not a high spade while the queen is out, hearts last
      const pref = byV.filter(c => c[1] !== 'H' && !(qsOut && c[1] === 'S' && v(c) >= 12 && !p.hand.includes('QS')) && c !== 'QS');
      return { type: 'play', card: (pref[0] || byV[0]) };
    }
    const lead = g.trick[0].c[1], trickPts = E.points(g.trick.map(x => x.c));
    const win = g.trick.filter(x => x.c[1] === lead).reduce((a, b) => v(b.c) > v(a.c) ? b : a).c;
    if (ok[0][1] === lead) {
      const under = byV.filter(c => v(c) < v(win));
      const last = g.trick.length === 3;
      if (last && !trickPts) { const hi = byV.filter(c => c !== 'QS'); return { type: 'play', card: (hi[hi.length - 1] || byV[byV.length - 1]) }; }
      if (under.length) return { type: 'play', card: under[under.length - 1] };
      const notQ = byV.filter(c => c !== 'QS');
      return { type: 'play', card: last ? (notQ[notQ.length - 1] || byV[0]) : (notQ[0] || byV[0]) };
    }
    // void: dump the worst card
    return { type: 'play', card: ok.slice().sort((a, b) => danger(b, p.hand) - danger(a, p.hand))[0] };
  }
  return { next };
})();
if (typeof module !== 'undefined') module.exports = Bot;
