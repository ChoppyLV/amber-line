// Spades: bot games with invariants + unit tests (bidding, leads, trumps, contract/nil/bag scoring, the end).
'use strict';
const T = require('../../../shared/testkit.js')('spades');
const { E, check, throws } = T;
const K = require('../../../shared/cards.js');

// ---------------- invariants ----------------
function invariant(g) {
  if (g.phase === 'bid' || g.phase === 'play') {
    const all = g.trick.map(x => x.c).concat(...g.players.map(p => p.hand));
    if (all.length !== 52 - 4 * g.tricks || new Set(all).size !== all.length) return 'card count ' + all.length;
    if (g.taken.reduce((a, b) => a + b, 0) !== g.tricks) return 'tricks taken do not add up';
    if (g.phase === 'play' && g.bids.some(b => b === null)) return 'playing before every bid';
    const sizes = g.players.map((p, i) => p.hand.length + (g.trick.some(x => x.p === i) ? 1 : 0));
    if (new Set(sizes).size !== 1) return 'hand sizes ' + sizes;
  }
  if (g.bags.some(b => b < 0 || b >= 10)) return 'bags out of range ' + g.bags;
  return null;
}
function onEnd(g) {
  const [a, b] = g.score, Tg = g.options.target;
  if (!(a <= -200 || b <= -200 || ((a >= Tg || b >= Tg) && a !== b))) return 'ended too early ' + g.score;
  const w = g.players.findIndex(p => p.id === g.winner);
  if (w >= 0 && g.results.filter(r => r.place === 1).length !== 2) return 'two winners expected';
  return null;
}
T.sims({ n: 300, sizes: [4], options: [{ target: 300 }, { target: 500 }, { target: 300 }], invariant, onEnd, replays: 20 });

// ---------------- scoring ----------------
const S = (bids, taken, t) => E.scoreTeam(bids, taken, t);
check('score: contract made + bags', S([4, 3, 3, 2], [5, 3, 3, 2], 0).pts === 71 && S([4, 3, 3, 2], [5, 3, 3, 2], 0).bags === 1);
check('score: contract missed', S([4, 3, 3, 2], [3, 3, 3, 4], 0).pts === -70 && S([4, 3, 3, 2], [3, 3, 3, 4], 0).made === false);
check('score: nil made', S([0, 3, 4, 2], [0, 4, 5, 4], 0).pts === 100 + 41 && S([0, 3, 4, 2], [0, 4, 5, 4], 0).bags === 1, S([0, 3, 4, 2], [0, 4, 5, 4], 0));
const nf = S([0, 3, 4, 2], [2, 4, 4, 3], 0);
check('score: nil failed: −100, its tricks are bags, not for the partner', nf.pts === -100 + 40 + 2 && nf.bags === 2 && nf.counted === 4, nf);
// the last trick of a hand: team 0 bid 6 and has 11 tricks, team 1 bid 6 and has 1; p3 wins the last trick
function lastHand(score, bags) {
  const g = E.newGame({ target: 300 }); for (let i = 0; i < 4; i++) E.addPlayer(g, 'p' + i, 'P' + i, 'p' + i, true); E.start(g, 4);
  g.phase = 'play'; g.bids = [3, 3, 3, 3]; g.tricks = 12; g.taken = [7, 1, 4, 0]; g.bags = bags; g.score = score;
  g.players.forEach((p, i) => p.hand = [['2H', '3H', '4H', '5H'][i]]); g.trick = []; g.turn = 0;
  ['p0', 'p1', 'p2', 'p3'].forEach(id => E.act(g, id, { type: 'play', card: g.players.find(p => p.id === id).hand[0] }));
  return g;
}
{
  const g = lastHand([100, 100], [6, 0]);   // team 0: +60 + 5 bags → 11 bags → −100, 1 left; team 1: set, −60
  check('bags: 10 bags → −100', g.bags.join() === '1,0' && g.score.join() === '65,40' && g.lastHand.res[0].bagPenalty === 100, [g.bags, g.score]);
  const h = lastHand([250, 100], [0, 0]);    // 250 + 65 = 315 ≥ 300
  check('end: target reached → that team wins, partners share 1st place', h.phase === 'over' && h.winner === 'p0' && h.results.filter(r => r.place === 1).map(r => r.id).sort().join() === 'p0,p2', h.results);
  const m = lastHand([100, -150], [0, 0]);   // team 1 set again: −210
  check('end: a team at −200 loses', m.phase === 'over' && m.winner === 'p0');
}
// ---------------- play rules ----------------
function game(hands) {
  const g = E.newGame(); for (let i = 0; i < 4; i++) E.addPlayer(g, 'p' + i, 'P' + i, 'p' + i, true); E.start(g, 5);
  g.dealer = 3; g.players.forEach((p, i) => p.hand = hands[i].slice()); g.phase = 'bid'; g.turn = 0; g.bids = [null, null, null, null];
  return g;
}
const HS = [
  ['AS', '2H', '3H', '4H', '5H', '6H', '7H', '8H', '9H', 'TH', 'JH', 'QH', 'KH'],
  ['2S', '3S', '2D', '3D', '4D', '5D', '6D', '7D', '8D', '9D', 'TD', 'JD', 'QD'],
  ['4S', '5S', '6S', '7S', '8S', '9S', 'TS', 'JS', 'QS', 'KS', 'AH', 'KD', 'AD'],
  ['2C', '3C', '4C', '5C', '6C', '7C', '8C', '9C', 'TC', 'JC', 'QC', 'KC', 'AC'],
];
{
  const g = game(HS);
  check('bid: in turn from the left of the dealer', throws(() => E.act(g, 'p1', { type: 'bid', n: 3 })));
  check('bid: 0..13 only', throws(() => E.act(g, 'p0', { type: 'bid', n: 14 })));
  ['p0', 'p1', 'p2', 'p3'].forEach((id, k) => E.act(g, id, { type: 'bid', n: [2, 0, 5, 4][k] }));
  check('bid: then play, left of the dealer leads', g.phase === 'play' && g.turn === 0 && g.bids.join() === '2,0,5,4');
  check('lead: no spades before they are broken', throws(() => E.act(g, 'p0', { type: 'play', card: 'AS' })));
  E.act(g, 'p0', { type: 'play', card: '2H' });
  E.act(g, 'p1', { type: 'play', card: '2S' });
  check('follow: must follow suit', throws(() => E.act(g, 'p2', { type: 'play', card: 'KD' })));
  check('trump: a spade on another suit breaks spades', g.broken);
  E.act(g, 'p2', { type: 'play', card: 'AH' });
  E.act(g, 'p3', { type: 'play', card: '2C' });
  check('trump: the spade wins the trick', g.taken[1] === 1 && g.turn === 1);
  check('lead: spades allowed once broken', E.legal(g, g.players[1].hand).includes('3S'));
  check('lead: only spades → spades allowed', E.legal({ trick: [], broken: false }, ['2S', '3S']).length === 2);
}
{ // view
  const g = game(HS); const v = E.view(g, 'p0');
  check('view: own hand only', v.players[0].hand.length === 13 && v.players[1].hand === null && v.players[1].count === 13);
  check('teams: seats 1+3 and 2+4', E.team(0) === E.team(2) && E.team(1) === E.team(3) && E.team(0) !== E.team(1));
}
T.done();
