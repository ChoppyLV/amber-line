// Liar's Dice bot: knows its own dice, treats the others' dice as random, and works with the chance that a
// bid is true (binomial). Calls "liar" when the last bid is unlikely; otherwise makes the most likely raise,
// with a little bluffing. Used by ?sandbox, lobby bots and the tests.
const Bot = (function () {
  'use strict';
  const E = typeof Engine !== 'undefined' ? Engine : require('./engine.js');
  // P(X >= k) for X ~ Binomial(n, p)
  function atLeast(k, n, p) {
    if (k <= 0) return 1; if (k > n) return 0;
    let s = 0, c = 1;   // c = C(n, j)
    for (let j = 0; j <= n; j++) { if (j >= k) s += c * Math.pow(p, j) * Math.pow(1 - p, n - j); c = c * (n - j) / (j + 1); }
    return Math.min(1, s);
  }
  // chance that "at least q dice show f" given my dice
  function chance(g, me, q, f) {
    const wild = g.options.onesWild === 'on';
    const mine = me.dice.filter(d => d === f || (wild && f !== 1 && d === 1)).length;
    const unknown = E.totalDice(g) - me.dice.length, p = wild && f !== 1 ? 1 / 3 : 1 / 6;
    return atLeast(q - mine, unknown, p);
  }
  function next(g, pid) {
    if (!E.actors(g).includes(pid)) return null;
    const me = g.players.find(p => p.id === pid), prev = g.bid;
    const truth = prev ? chance(g, me, prev.q, prev.f) : 1;
    // candidate raises: the smallest legal bid on each face, plus one more die on it
    const cands = [];
    for (let f = 1; f <= 6; f++) {
      const b = E.minBid(g, f, prev); if (!b) continue;
      cands.push(b); if (!E.bidError(g, { q: b.q + 1, f }, prev)) cands.push({ q: b.q + 1, f });
      // a bid near what I expect there to be (keeps openings from being a timid "1 × f")
      const wild = g.options.onesWild === 'on', p = wild && f !== 1 ? 1 / 3 : 1 / 6;
      const mine = me.dice.filter(d => d === f || (wild && f !== 1 && d === 1)).length;
      const q = Math.floor(mine + (E.totalDice(g) - me.dice.length) * p * 0.8);
      if (q > b.q + 1 && !E.bidError(g, { q, f }, prev)) cands.push({ q, f });
    }
    // the biggest bid that is still likely enough (bigger bids push the risk on to the next player);
    // if none is, the most likely one
    const nerve = 0.55 + Math.random() * 0.2;
    let best = null, bs = -1;
    for (const b of cands) { const c = chance(g, me, b.q, b.f), s = c >= nerve ? 10 + b.q + Math.random() * 0.5 : c; if (s > bs) { bs = s; best = b; } }
    if (prev && (!best || truth < 0.22 + Math.random() * 0.1 || (truth < 0.45 && chance(g, me, best.q, best.f) < truth))) return { type: 'liar' };
    if (!best) return { type: 'liar' };
    return { type: 'bid', q: best.q, f: best.f };
  }
  return { next, chance, atLeast };
})();
if (typeof module !== 'undefined') module.exports = Bot;
