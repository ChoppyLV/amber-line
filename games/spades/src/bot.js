// Spades bot: bids by counting likely tricks (aces, guarded kings, long/high spades, short suits to trump),
// bids Nil with a hand of low cards. In play it wins cheaply while the team still needs tricks, ducks once the
// contract is made (no bags), never overtakes its partner, protects a Nil partner and ducks when it bid Nil.
// Used by ?sandbox, lobby bots and the tests.
const Bot = (function () {
  'use strict';
  const E = typeof Engine !== 'undefined' ? Engine : require('./engine.js');
  const K = typeof Cards !== 'undefined' ? Cards : require('../../../shared/cards.js');
  const v = K.value;
  function estimate(hand) {
    const by = s => hand.filter(c => c[1] === s), sp = by('S');
    let t = 0;
    for (const s of ['H', 'D', 'C']) {
      const cs = by(s), has = r => cs.some(c => c[0] === r);
      if (has('A')) t += 1;
      if (has('K')) t += cs.length >= 2 ? 0.8 : 0.3;
      if (has('Q') && cs.length >= 3) t += 0.3;
      if (cs.length <= 1 && sp.length >= 2) t += cs.length ? 0.5 : 0.9;   // short suit → ruffs
    }
    sp.forEach(c => { if (v(c) >= 12) t += 0.9; else if (v(c) >= 10) t += 0.4; });
    t += Math.max(0, sp.length - 3) * 0.7;
    return t;
  }
  const nilOk = hand => !hand.some(c => v(c) >= 12) && hand.filter(c => c[1] === 'S').every(c => v(c) <= 8) && hand.filter(c => c[1] === 'S').length <= 3;
  function next(g, pid) {
    if (!E.actors(g).includes(pid)) return null;
    const i = g.players.findIndex(p => p.id === pid), p = g.players[i], pi = (i + 2) % 4;
    if (g.phase === 'bid') {
      const est = estimate(p.hand);
      if (est < 1.2 && nilOk(p.hand) && g.bids[pi] !== 0) return { type: 'bid', n: 0 };
      return { type: 'bid', n: Math.max(1, Math.min(13, Math.round(est))) };
    }
    const ok = E.legal(g, p.hand), byV = ok.slice().sort((a, b) => v(a) - v(b) + (a[1] === 'S') * 20 - (b[1] === 'S') * 20);
    const myNil = g.bids[i] === 0, partnerNil = g.bids[pi] === 0;
    const need = (g.bids[i] || 0) + (g.bids[pi] || 0) - (myNil ? 0 : g.taken[i]) - (partnerNil ? 0 : g.taken[pi]);
    const wantWin = !myNil && (need > 0 || partnerNil);
    const beats = (c, plays) => { const w = K.trickWinner(plays.concat([{ p: -1, c }]), 'S'); return w === -1; };
    if (!g.trick.length) {
      if (myNil) return { type: 'play', card: byV[0] };
      if (wantWin) { const ace = ok.find(c => c[0] === 'A' && c[1] !== 'S'); if (ace) return { type: 'play', card: ace }; }
      return { type: 'play', card: byV[0] };
    }
    const winners = ok.filter(c => beats(c, g.trick)).sort((a, b) => (a[1] === 'S') - (b[1] === 'S') || v(a) - v(b));
    const curW = K.trickWinner(g.trick, 'S'), partnerWinning = curW === pi;
    if (myNil || !wantWin || (partnerWinning && !partnerNil)) {
      // duck: highest card that still loses, else the lowest
      const losers = ok.filter(c => !beats(c, g.trick)).sort((a, b) => v(b) - v(a) - (a[1] === 'S') * 20 + (b[1] === 'S') * 20);
      return { type: 'play', card: losers[0] || byV[0] };
    }
    if (winners.length) return { type: 'play', card: winners[0] };
    return { type: 'play', card: byV[0] };
  }
  return { next, estimate };
})();
if (typeof module !== 'undefined') module.exports = Bot;
