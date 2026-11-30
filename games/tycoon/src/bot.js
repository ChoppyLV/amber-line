// Baltic Tycoon bot: buys most property early (more eagerly when it completes or blocks a colour group), keeps a
// cash reserve later on, leaves jail early in the game and sits in it later. Used by ?sandbox, lobby bots, tests.
const Bot = (function () {
  'use strict';
  const E = typeof Engine !== 'undefined' ? Engine : require('./engine.js');
  const D = E.D, SQ = D.SQUARES;
  const unownedCount = g => D.PROPS.filter(sq => g.props[sq].owner === null).length;
  // how much the bot wants square sq (0 = not at all, >1 = strongly)
  function desire(g, pi, sq) {
    const s = SQ[sq];
    if (s.kind !== 'street') return 1;
    const grp = D.groupSquares(s.group), mine = grp.filter(q => g.props[q].owner === pi).length, others = new Set(grp.map(q => g.props[q].owner).filter(o => o !== null && o !== pi));
    if (mine === grp.length - 1) return 3;           // completes a set
    if (others.size === 1 && grp.filter(q => g.props[q].owner !== null && g.props[q].owner !== pi).length === grp.length - 1) return 2;   // blocks one
    return mine ? 1.5 : 1;
  }
  function next(g, pid) {
    if (!E.actors(g).includes(pid)) return null;
    const pi = g.players.findIndex(p => p.id === pid), p = g.players[pi];
    if (g.step === 'roll') {
      if (p.inJail) {
        const early = unownedCount(g) > 8;
        if (p.jailCards && p.jailCards.length && early) return { type: 'useCard' };
        if (early && p.cash > 300) return { type: 'payJail' };
      }
      return { type: 'roll' };
    }
    if (g.step === 'buy') {
      const price = SQ[g.buySq].price, d = desire(g, pi, g.buySq), reserve = unownedCount(g) > 14 ? 60 : 200 / d;
      return { type: p.cash - price >= reserve ? 'buy' : 'decline' };
    }
    return { type: 'end' };
  }
  return { next, desire };
})();
if (typeof module !== 'undefined') module.exports = Bot;
