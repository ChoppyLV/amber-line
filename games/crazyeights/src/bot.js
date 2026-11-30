// Crazy Eights bot: plays a matching card from its longest suit, keeps eights for when nothing else fits,
// uses twos/queens/aces against a player close to going out, names the suit it holds most of.
// Used by ?sandbox, lobby bots and the tests.
const Bot = (function () {
  'use strict';
  const E = typeof Engine !== 'undefined' ? Engine : require('./engine.js');
  const K = typeof Cards !== 'undefined' ? Cards : require('../../../shared/cards.js');
  function bestSuit(hand) {
    const n = { S: 0, H: 0, D: 0, C: 0 }; hand.forEach(c => { if (c[0] !== '8') n[c[1]] += 1 + E.penalty(c) / 20; });
    return K.SUITS.slice().sort((a, b) => n[b] - n[a])[0];
  }
  function next(g, pid) {
    if (!E.actors(g).includes(pid)) return null;
    const i = g.players.findIndex(p => p.id === pid), p = g.players[i], n = g.players.length;
    let options = p.hand.filter(c => E.canPlay(g, c));
    if (g.drew) options = options.filter(c => c === g.drew);
    if (!options.length) return g.pending || (!g.drew && (g.stock.length || g.discard.length > 1)) ? { type: 'draw' } : { type: 'pass' };
    const nextP = g.players[((i + g.dir) % n + n) % n], danger = nextP.hand.length <= 2;
    const special = c => (c[0] === '2' && g.options.twos !== 'off') || (c[0] === 'Q' && g.options.queens === 'skip') || (c[0] === 'A' && g.options.aces === 'reverse');
    const suitCount = s => p.hand.filter(c => c[1] === s && c[0] !== '8').length;
    const score = c => (c[0] === '8' ? (p.hand.length === 1 ? 100 : -50) : 0) + suitCount(c[1]) * 3 + E.penalty(c) / 4 + (special(c) ? (danger ? 30 : -2) : 0) + Math.random();
    const c = options.slice().sort((a, b) => score(b) - score(a))[0];
    return c[0] === '8' ? { type: 'play', card: c, suit: bestSuit(p.hand.filter(x => x !== c)) || c[1] } : { type: 'play', card: c };
  }
  return { next };
})();
if (typeof module !== 'undefined') module.exports = Bot;
