// Preferans bot: counts likely tricks for each trump (honours + length) to bid, keeps its best suit and discards
// short low cards, whists when it holds enough defensive tricks, and in play either goes for tricks (declarer,
// whisters) or avoids them (raspasy, misère). Used by ?sandbox, lobby bots and the tests.
const Bot = (function () {
  'use strict';
  const E = typeof Engine !== 'undefined' ? Engine : require('./engine.js');
  const K = typeof Cards !== 'undefined' ? Cards : require('../../../shared/cards.js');
  const v = K.value;
  const CFG = { bidAt: 4.5, reach: 1 };   // bid with this many expected tricks; up to floor(estimate + reach)
  // expected tricks with a trump suit (or 'N' for no trumps)
  function estimate(hand, trump) {
    let t = 0;
    for (const s of ['S', 'C', 'D', 'H']) {
      const cs = hand.filter(c => c[1] === s).sort((a, b) => v(b) - v(a)), n = cs.length, has = r => cs.some(c => c[0] === r);
      if (s === trump) { t += (has('A') ? 1 : 0) + (has('K') && n >= 2 ? 0.9 : 0) + (has('Q') && n >= 3 ? 0.6 : 0) + Math.max(0, n - 3) * 0.9; }
      else {
        t += (has('A') ? 1 : 0) + (has('K') ? (has('A') ? 0.9 : n >= 2 ? 0.6 : 0.1) : 0) + (has('Q') && n >= 3 && (has('A') || has('K')) ? 0.4 : 0);
        if (trump === 'N' && has('A') && has('K') && n >= 4) t += (n - 3) * 0.6;
      }
    }
    return t + 0.3;
  }
  const best = hand => ['S', 'C', 'D', 'H', 'N'].map(s => ({ s, e: estimate(hand, s) - (s === 'N' ? 0.6 : 0) })).sort((a, b) => b.e - a.e)[0];
  function misereSafe(hand) {
    if (hand.filter(c => v(c) >= 12).length > 1) return false;
    return ['S', 'C', 'D', 'H'].every(s => { const cs = hand.filter(c => c[1] === s).map(v).sort((a, b) => a - b); return cs.every((x, k) => x <= 7 + 2 * k); });
  }
  // the winner seat of the current trick if `card` is added by `seat` (-1 = nobody / not decided)
  function winnerWith(g, seat, card) {
    const plays = g.trick.concat([{ p: seat, c: card }]);
    if (g.mode === 'raspasy' && g.tricks < 2) { const s = g.talon[g.tricks][1], f = plays.filter(x => x.c[1] === s); return f.length ? K.trickWinner(f, null) : -1; }
    return K.trickWinner(plays, g.contract ? E.trumpOf(g.contract) : null);
  }
  function next(g, pid) {
    if (!E.actors(g).includes(pid)) return null;
    const i = g.players.findIndex(p => p.id === pid), p = g.players[i];
    if (g.phase === 'bid') {
      const b = best(p.hand), mineSaid = g.bids[i] !== null;
      if (!mineSaid && g.high < E.rank('M') && misereSafe(p.hand) && b.e < 5.5) return { type: 'bid', bid: 'M' };
      if (g.bids[i] === 'M') return { type: 'pass' };
      if (b.e < CFG.bidAt) return { type: 'pass' };
      const max = E.rank(Math.max(6, Math.min(10, Math.floor(b.e + CFG.reach))) + b.s);
      let r = g.high + 1; if (E.BIDS[r] === 'M') r++;
      return r <= max && r < E.BIDS.length ? { type: 'bid', bid: E.BIDS[r] } : { type: 'pass' };
    }
    if (g.phase === 'discard') {
      if (g.mode === 'misere') return { type: 'discard', cards: p.hand.slice().sort((a, b) => v(b) - v(a)).slice(0, 2) };
      const b = best(p.hand), tr = b.s === 'N' ? null : b.s;
      const len = s => p.hand.filter(c => c[1] === s).length;
      const cards = p.hand.filter(c => c[1] !== tr && c[0] !== 'A').sort((a, b2) => len(a[1]) - len(b2[1]) || v(a) - v(b2)).slice(0, 2);
      while (cards.length < 2) cards.push(p.hand.find(c => !cards.includes(c)));
      const after = p.hand.filter(c => !cards.includes(c)), est = estimate(after, b.s);
      // the cheapest contract in my suit, raised to what I expect to take (never below the winning bid)
      let contract = E.BIDS.find((x, r) => r >= g.high && x !== 'M' && x.slice(-1) === b.s);
      if (contract) { const want = Math.min(10, Math.floor(est + 0.3)); if (want > E.level(contract)) contract = want + b.s; }
      if (!contract || E.level(contract) > est + 1) contract = E.BIDS[g.high];
      return { type: 'discard', cards, contract };
    }
    if (g.phase === 'whist') {
      const L = E.level(g.contract), tr = E.trumpOf(g.contract);
      let d = 0;
      for (const s of ['S', 'C', 'D', 'H']) {
        const cs = p.hand.filter(c => c[1] === s), has = r => cs.some(c => c[0] === r);
        if (s === tr) d += Math.max(0, cs.length - 2) * 0.5 + (has('A') ? 0.6 : 0);
        else d += (has('A') ? 0.9 : 0) + (has('K') && cs.length >= 2 ? 0.5 : 0);
      }
      const need = L <= 7 ? E.DUTY[L] / 2 : 0.8;
      return { type: d + Math.random() * 0.6 >= need ? 'whist' : 'pass' };
    }
    // play
    const seat = g.turn, hand = g.players[seat].hand, ok = E.legal(g, hand), byV = ok.slice().sort((a, b) => v(a) - v(b));
    const d = g.declarer;
    let want;
    if (g.mode === 'raspasy') want = false;
    else if (g.mode === 'misere') want = seat === d ? false : null;   // defenders: make the declarer win
    else want = true;
    if (want === null) {    // misère defender: stay under the declarer's card, lead low
      if (!g.trick.length) return { type: 'play', card: byV[0] };
      const under = byV.filter(c => winnerWith(g, seat, c) !== seat);
      return { type: 'play', card: under.length ? under[under.length - 1] : byV[0] };
    }
    if (!g.trick.length && !(g.mode === 'raspasy' && g.tricks < 2)) {
      if (!want) return { type: 'play', card: byV[0] };
      const aces = ok.filter(c => c[0] === 'A'); if (aces.length) return { type: 'play', card: aces[0] };
      return { type: 'play', card: seat === d ? byV[byV.length - 1] : byV[0] };
    }
    const wins = byV.filter(c => winnerWith(g, seat, c) === seat), loses = byV.filter(c => winnerWith(g, seat, c) !== seat);
    if (!want) return { type: 'play', card: loses.length ? loses[loses.length - 1] : byV[byV.length - 1] };
    const partner = seat === d ? -1 : [0, 1, 2].find(k => k !== d && k !== seat);
    const cur = g.trick.length ? (g.mode === 'raspasy' && g.tricks < 2 ? -2 : K.trickWinner(g.trick, g.contract ? E.trumpOf(g.contract) : null)) : -2;
    if (partner >= 0 && cur === partner && g.trick.length === 2) return { type: 'play', card: byV[0] };
    return { type: 'play', card: wins.length ? wins[0] : byV[0] };
  }
  return { next, estimate, misereSafe, CFG };
})();
if (typeof module !== 'undefined') module.exports = Bot;
