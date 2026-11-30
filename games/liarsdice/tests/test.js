// Liar's Dice: bot games with invariants + unit tests (raising, liar resolution, wild ones, elimination, view).
'use strict';
const T = require('../../../shared/testkit.js')('liarsdice');
const { E, B, check, throws } = T;

// ---------------- invariants ----------------
// dice only ever go down by one per "liar" call; every bid is a legal raise over the one before it
let prevBid = null, prevTotal = null, prevRound = null;
function invariant(g) {
  const total = g.players.reduce((s, p) => s + p.dice.length, 0);
  for (const p of g.players) {
    if (p.dice.length > E.DICE) return 'more than 5 dice';
    if (p.dice.some(d => d < 1 || d > 6 || !Number.isInteger(d))) return 'bad die value';
    if (g.phase !== 'over' && !p.dice.length !== g.out.includes(p.id)) return 'out list does not match dice';
  }
  if (prevTotal !== null) {
    if (g.round !== prevRound || g.phase === 'over') { if (total !== prevTotal - 1) return `a challenge removed ${prevTotal - total} dice`; }
    else {
      if (total !== prevTotal) return 'dice changed without a challenge';
      if (!g.bid) return 'bid disappeared mid-round';
      if (prevBid && E.bidError(g, g.bid, prevBid)) return 'illegal raise ' + JSON.stringify([prevBid, g.bid]);
    }
  }
  if (g.bid && g.bid.q > total) return 'bid above the dice on the table';
  if (g.phase === 'play' && !g.players[g.turn].dice.length) return 'turn on a player who is out';
  prevBid = g.bid; prevTotal = total; prevRound = g.round;
  if (g.phase === 'over') prevTotal = null;
  return null;
}
function onEnd(g) {
  prevTotal = null; prevBid = null;
  const alive = g.players.filter(p => p.dice.length);
  if (alive.length !== 1) return 'not exactly one player left with dice';
  if (g.winner !== alive[0].id || g.results[0].id !== g.winner) return 'wrong winner';
  if (g.results.length !== g.players.length) return 'results do not list everyone';
  return null;
}
const wrapped = (g, s) => { if (s === 1) { prevTotal = null; prevBid = null; } return invariant(g); };
T.sims({ n: 360, sizes: [2, 3, 4, 5, 6], options: [{ onesWild: 'off' }, { onesWild: 'on' }], invariant: wrapped, onEnd });

// ---------------- unit tests ----------------
function table(dice, options) {
  const g = E.newGame(options);
  dice.forEach((d, i) => E.addPlayer(g, 'p' + i, 'P' + i, 'p' + i, true));
  E.start(g, 3);
  g.players.forEach((p, i) => p.dice = dice[i].slice());
  g.turn = 0; g.bid = null;
  return g;
}
{ // raising (plain)
  const g = table([[2, 3, 3, 5, 6], [1, 1, 4, 4, 6]]);
  check('liar: cannot call before a bid', throws(() => E.act(g, 'p0', { type: 'liar' })));
  check('turn: only the player to act', throws(() => E.act(g, 'p1', { type: 'bid', q: 2, f: 3 })));
  E.act(g, 'p0', { type: 'bid', q: 2, f: 3 });
  check('raise: same quantity, lower face is illegal', throws(() => E.act(g, 'p1', { type: 'bid', q: 2, f: 2 })));
  check('raise: same bid is illegal', throws(() => E.act(g, 'p1', { type: 'bid', q: 2, f: 3 })));
  check('raise: more than all dice is illegal', throws(() => E.act(g, 'p1', { type: 'bid', q: 11, f: 6 })));
  E.act(g, 'p1', { type: 'bid', q: 2, f: 4 });
  check('raise: same quantity, higher face', g.bid.q === 2 && g.bid.f === 4 && g.bid.by === 'p1');
  E.act(g, 'p0', { type: 'bid', q: 3, f: 2 });
  check('raise: more dice, any face', g.bid.q === 3 && g.bid.f === 2);
  check('plain: ones are not wild', E.count(g, 4) === 2 && E.count(g, 1) === 2);
}
{ // liar: the bid was true → the caller loses a die and opens next round
  const g = table([[2, 3, 3, 5, 6], [1, 3, 4, 4, 6]]);
  E.act(g, 'p0', { type: 'bid', q: 3, f: 3 });
  E.act(g, 'p1', { type: 'liar' });
  check('liar: true bid → caller loses a die', g.players[1].dice.length === 4 && g.players[0].dice.length === 5, g.players.map(p => p.dice.length));
  check('liar: loser opens next round', g.turn === 1 && g.bid === null && g.round === 2);
  check('liar: last reveal kept', g.last && g.last.count === 3 && g.last.loser === 'p1' && g.last.dice.length === 2);
}
{ // liar: the bid was false → the bidder loses
  const g = table([[2, 3, 3, 5, 6], [1, 2, 4, 4, 6]]);
  E.act(g, 'p0', { type: 'bid', q: 3, f: 3 });
  E.act(g, 'p1', { type: 'liar' });
  check('liar: false bid → bidder loses a die', g.players[0].dice.length === 4 && g.players[1].dice.length === 5);
  check('liar: bidder opens next round', g.turn === 0);
}
{ // wild ones
  const o = { onesWild: 'on' };
  const g = table([[1, 3, 3, 5, 6], [1, 1, 4, 4, 6]], o);
  check('wild: ones count for other faces', E.count(g, 4) === 5 && E.count(g, 3) === 5 && E.count(g, 1) === 3);
  check('wild: cannot open on ones', throws(() => E.act(g, 'p0', { type: 'bid', q: 2, f: 1 })));
  E.act(g, 'p0', { type: 'bid', q: 5, f: 4 });
  check('wild: to ones needs half rounded up', !!E.bidError(g, { q: 2, f: 1 }, g.bid) && !E.bidError(g, { q: 3, f: 1 }, g.bid));
  E.act(g, 'p1', { type: 'bid', q: 3, f: 1 });
  check('wild: from ones needs double + 1', !!E.bidError(g, { q: 6, f: 6 }, g.bid) && !E.bidError(g, { q: 7, f: 2 }, g.bid));
  check('wild: ones to more ones', !!E.bidError(g, { q: 3, f: 1 }, g.bid) && !E.bidError(g, { q: 4, f: 1 }, g.bid));
  E.act(g, 'p0', { type: 'liar' });
  check('wild: 3 ones on the table → caller loses', g.players[0].dice.length === 4);
  const h = table([[1, 3, 3, 5, 6], [1, 1, 4, 4, 6]]);
  check('plain: ones may open and follow normally', !E.bidError(h, { q: 2, f: 1 }, null) && !E.bidError(h, { q: 2, f: 2 }, { q: 2, f: 1 }));
}
{ // elimination, turn order, the end
  const g = table([[2], [3], [4]]);
  E.act(g, 'p0', { type: 'bid', q: 2, f: 3 });
  E.act(g, 'p1', { type: 'bid', q: 3, f: 3 });
  E.act(g, 'p2', { type: 'liar' });
  check('out: a player with no dice is out', g.out.join() === 'p1' && !g.players[1].dice.length);
  check('out: the next player opens when the loser is out', g.turn === 2, g.turn);
  check('out: skipped in turn order', (E.act(g, 'p2', { type: 'bid', q: 1, f: 2 }), g.turn === 0));
  g.players[0].dice = [5]; g.players[2].dice = [6];
  E.act(g, 'p0', { type: 'bid', q: 2, f: 6 });
  E.act(g, 'p2', { type: 'liar' });
  check('end: last player with dice wins', g.phase === 'over' && g.winner === 'p2' && g.results.map(r => r.id).join() === 'p2,p0,p1', g.results);
}
{ // view hides other players' dice; the bot only bids or calls
  const g = table([[2, 3, 3, 5, 6], [1, 1, 4, 4, 6]]);
  const v = E.view(g, 'p0');
  check('view: own dice visible, others hidden', v.players[0].dice.length === 5 && v.players[1].dice === null && v.players[1].count === 5 && v.total === 10);
  check('view: rule helpers work on a view', !E.bidError(v, { q: 2, f: 3 }, null) && E.totalDice(v) === 10);
  check('bot: opens with a bid', B.next(g, 'p0').type === 'bid');
  g.bid = { q: 10, f: 6, by: 'p0' }; g.turn = 1;
  check('bot: calls an impossible bid', B.next(g, 'p1').type === 'liar');
  check('bot: binomial', Math.abs(B.atLeast(1, 2, 0.5) - 0.75) < 1e-9 && B.atLeast(0, 3, 0.2) === 1 && B.atLeast(4, 3, 0.2) === 0);
}
T.done();
