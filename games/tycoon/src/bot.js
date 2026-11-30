// Baltic Tycoon bot: buys most property early (more eagerly when it completes or blocks a colour group), bids in
// auctions up to what a square is worth to it, builds evenly on full groups while its cash stays above a safety
// reserve, pays off mortgages when rich, and when it can't pay: sells buildings and mortgages (least valuable first)
// before giving up. Trades: accepts offers that improve its position by a value model (a full colour group is worth far
// more than its streets) and never hands an opponent a set for little; offers cash for the street that completes one
// of its own sets, priced so that the other side's value model gains too. Used by ?sandbox, lobby bots and the tests.
const Bot = (function () {
  'use strict';
  const E = typeof Engine !== 'undefined' ? Engine : require('./engine.js');
  const D = E.D, SQ = D.SQUARES;
  const unownedCount = g => D.PROPS.filter(sq => g.props[sq].owner === null).length;
  // how much the bot wants square sq (1 = normal, 3 = it completes a group)
  function desire(g, pi, sq) {
    const s = SQ[sq];
    if (s.kind !== 'street') return s.kind === 'harbour' ? 1.2 + 0.2 * D.PROPS.filter(q => SQ[q].kind === 'harbour' && g.props[q].owner === pi).length : 1;
    const grp = D.groupSquares(s.group), mine = grp.filter(q => g.props[q].owner === pi).length;
    const theirs = grp.filter(q => g.props[q].owner !== null && g.props[q].owner !== pi);
    if (mine === grp.length - 1) return 3;                                          // completes a set
    if (theirs.length === grp.length - 1 && new Set(theirs.map(q => g.props[q].owner)).size === 1) return 2;   // blocks one
    return mine ? 1.5 : 1;
  }
  // the most rent any opponent could charge on one square right now (danger → keep more cash)
  function danger(g, pi) { let m = 0; D.PROPS.forEach(sq => { const pr = g.props[sq]; if (pr.owner !== null && pr.owner !== pi) m = Math.max(m, E.rent(g, sq, 7)); }); return m; }
  const reserveFor = (g, pi) => Math.min(600, 120 + danger(g, pi) * 0.6);
  // raise money: sell the cheapest buildings first, then mortgage what hurts least
  function raise(g, pi) {
    const mine = E.ownedBy(g, pi);
    const built = mine.filter(sq => g.props[sq].houses).sort((a, b) => E.houseCost(a) - E.houseCost(b));
    for (const sq of built) { if (!E.sellError(g, pi, sq)) return { type: 'sell', sq }; }
    if (built.length) return { type: 'sellGroup', group: SQ[built[0]].group };
    const mort = mine.filter(sq => !E.mortgageError(g, pi, sq)).sort((a, b) => (desire(g, pi, a) >= 3 ? 1000 : 0) + SQ[a].price - ((desire(g, pi, b) >= 3 ? 1000 : 0) + SQ[b].price));
    if (mort.length) return { type: 'mortgage', sq: mort[0] };
    return null;
  }
  // ---- value model: what a player's holdings are worth to them (sets ×2.5, harbours in numbers, cash 1:1) ----
  function worth(g, pi, ownerOf, cash) {
    let v = cash;
    for (const grp of Object.keys(D.GROUPS)) {
      const sqs = D.groupSquares(grp), mine = sqs.filter(q => ownerOf(q) === pi);
      if (!mine.length) continue;
      const base = mine.reduce((s, q) => s + SQ[q].price - (g.props[q].mortgaged ? 0.55 * SQ[q].price : 0) + g.props[q].houses * E.houseCost(q), 0);
      v += mine.length === sqs.length ? base * 2.5 : base * (1 + 0.15 * (mine.length - 1));
    }
    const h = D.PROPS.filter(q => SQ[q].kind === 'harbour' && ownerOf(q) === pi).length, u = D.PROPS.filter(q => SQ[q].kind === 'utility' && ownerOf(q) === pi).length;
    return v + h * 200 * (1 + 0.25 * (h - 1)) + u * 150 * (u === 2 ? 1.3 : 1);
  }
  // value change for seat pi if trade T (from → to) happens
  function tradeDelta(g, T, pi) {
    const before = q => g.props[q].owner;
    const after = q => T.give.props.includes(q) ? T.to : T.get.props.includes(q) ? T.from : g.props[q].owner;
    const cashNow = g.players[pi].cash;
    const cashAfter = cashNow + (pi === T.to ? T.give.cash - T.get.cash : pi === T.from ? T.get.cash - T.give.cash : 0)
      + 30 * (pi === T.to ? T.give.jail - T.get.jail : pi === T.from ? T.get.jail - T.give.jail : 0);
    return worth(g, pi, after, cashAfter) - worth(g, pi, before, cashNow);
  }
  // accept if it helps me and doesn't help the other side far more (no sets for almost nothing)
  const acceptable = (mine, theirs) => mine >= 25 && theirs <= mine * 1.5 + 150;
  // a cash offer for the street that completes one of my sets
  function proposal(g, pi) {
    const p = g.players[pi], reserve = reserveFor(g, pi);
    let best = null, bestNet = 50;
    for (const grp of Object.keys(D.GROUPS)) {
      const sqs = D.groupSquares(grp), missing = sqs.filter(q => g.props[q].owner !== pi);
      if (missing.length !== 1 || sqs.some(q => g.props[q].houses)) continue;
      const sq = missing[0], j = g.props[sq].owner;
      if (j === null || g.players[j].bankrupt) continue;
      const probe = { from: pi, to: j, give: { props: [], cash: 0, jail: 0 }, get: { props: [sq], cash: 0, jail: 0 } };
      const G = tradeDelta(g, probe, pi), L = -tradeDelta(g, probe, j);
      const cash = Math.ceil(Math.max(L + 30, (G + 1.5 * L - 150) / 2.5 + 10));
      if (cash > p.cash - reserve) continue;
      if (G - cash > bestNet) { bestNet = G - cash; best = { type: 'offerTrade', to: j, give: { props: [], cash, jail: 0 }, get: { props: [sq], cash: 0, jail: 0 } }; }
    }
    return best;
  }
  function next(g, pid) {
    if (!E.actors(g).includes(pid)) return null;
    const pi = g.players.findIndex(p => p.id === pid), p = g.players[pi];
    if (g.trade && g.trade.to === pi) {
      const T = g.trade, mine = tradeDelta(g, T, pi), theirs = tradeDelta(g, T, T.from);
      if (E.tradeError(g, T.from, T.to, T.give, T.get)) return { type: 'declineTrade' };
      return { type: acceptable(mine, theirs) ? 'acceptTrade' : 'declineTrade' };
    }
    if (g.debts.length) {
      const d = g.debts[0];
      if (p.cash >= d.amount) return { type: 'payDebt' };
      return raise(g, pi) || { type: 'bankrupt' };
    }
    if (g.auction) {
      const A = g.auction;
      const value = A.kind === 'prop' ? SQ[A.sq].price * ({ 1: 1, 1.2: 1.05, 1.4: 1.15, 1.6: 1.25, 1.8: 1.35, 1.5: 1.2, 2: 1.35, 3: 1.9 }[desire(g, pi, A.sq)] || 1) : A.min * 1.6;
      const top = Math.min(value, p.cash - (A.kind === 'prop' ? 60 : 150));
      const want = Math.max(A.bid + 10, A.kind === 'house' ? A.min : E.MIN_BID);
      return want <= top ? { type: 'bid', amount: want } : { type: 'pass' };
    }
    if (g.houseRight === pi) {
      const sq = D.PROPS.find(q => SQ[q].kind === 'street' && !E.buildError(g, pi, q) && g.props[q].houses < 4);
      return { type: 'build', sq };
    }
    if (g.step === 'buy') {
      const price = SQ[g.buySq].price, d = desire(g, pi, g.buySq), reserve = unownedCount(g) > 14 ? 60 : 200 / d;
      return { type: p.cash - price >= reserve ? 'buy' : 'decline' };
    }
    // between moves: pay off mortgages, then build
    const reserve = reserveFor(g, pi);
    const mort = E.ownedBy(g, pi).filter(sq => g.props[sq].mortgaged).sort((a, b) => desire(g, pi, b) - desire(g, pi, a));
    if (mort.length && p.cash - E.unmortgageCost(mort[0]) > reserve + 300) return { type: 'unmortgage', sq: mort[0] };
    let best = null, gain = 0;
    for (const sq of E.ownedBy(g, pi)) {
      if (E.buildError(g, pi, sq) || p.cash - E.houseCost(sq) < reserve) continue;
      const h = g.props[sq].houses, r = SQ[sq].rent, v = (r[h + 1] - (h ? r[h] : r[0] * 2)) / E.houseCost(sq);
      if (v > gain) { gain = v; best = sq; }
    }
    if (best !== null) return { type: 'build', sq: best };
    if (!g.offers && (g.step === 'done' || g.step === 'roll') && (Bot.CFG.alwaysTrade || Math.random() < 0.35)) { const o = proposal(g, pi); if (o) return o; }
    if (g.step === 'roll') {
      if (p.inJail) {
        const early = unownedCount(g) > 8;
        if (p.jailCards.length && early) return { type: 'useCard' };
        if (early && p.cash > 300) return { type: 'payJail' };
      }
      return { type: 'roll' };
    }
    return { type: 'end' };
  }
  const CFG = { alwaysTrade: false };   // tests switch the 35% chance off
  return { next, desire, raise, worth, tradeDelta, proposal, CFG };
})();
if (typeof module !== 'undefined') module.exports = Bot;
