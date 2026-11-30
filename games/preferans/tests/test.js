// Preferans (Sochi): bot games with invariants + unit tests for bidding, talon, whist, play rules and scoring.
'use strict';
const T = require('../../../shared/testkit.js')('preferans');
const { E, check, throws } = T;
const K = require('../../../shared/cards.js');

// ---------------- invariants ----------------
function invariant(g) {
  if (g.phase === 'bid' || g.phase === 'play' || g.phase === 'whist' || g.phase === 'discard') {
    const inHands = g.players.reduce((s, p) => s + p.hand.length, 0);
    const out = g.phase === 'play' ? g.trick.length + 3 * g.tricks : 0;
    const side = g.phase === 'discard' ? 0 : 2;   // talon (bidding/raspasy) or the discard (contract/misère)
    if (inHands + out + side !== 32) return `card count ${inHands}+${out}+${side}`;
    const cards = [].concat(...g.players.map(p => p.hand), g.trick.map(x => x.c), g.mode === 'raspasy' || g.phase === 'bid' ? g.talon : g.phase === 'discard' ? [] : g.discard);
    if (new Set(cards).size !== cards.length) return 'duplicate cards';
    if (g.taken.reduce((a, b) => a + b, 0) > g.tricks) return 'more tricks taken than played';
    if (g.mode !== 'raspasy' && g.phase === 'play' && g.taken.reduce((a, b) => a + b, 0) !== g.tricks) return 'tricks lost';
  }
  if (g.pulka.some(x => x > g.options.pool || x < 0)) return 'pulka out of range ' + g.pulka;
  if (g.gora.some(x => x < 0)) return 'negative mountain';
  if (Math.abs(E.settle(g).reduce((a, b) => a + b, 0)) > 0.5) return 'settlement not zero-sum';
  return null;
}
function onEnd(g) {
  if (!g.pulka.every(x => x >= g.options.pool)) return 'ended before every pulka closed';
  if (g.results.length !== 3) return 'results';
  return null;
}
let modes = {};
T.sims({ n: 300, sizes: [3], options: [{ pool: 6 }, { pool: 10 }, { pool: 6 }], invariant: (g, s) => { if (g.mode) modes[g.mode] = 1; return invariant(g, s); }, onEnd, replays: 20 });
check('bot games reach every kind of hand', modes.contract && modes.raspasy && modes.passed, modes);

// ---------------- scoring ----------------
// a finished hand: declarer seat 0 unless given
function scored(o) {
  const g = E.newGame({ pool: o.pool || 10 }); for (let i = 0; i < 3; i++) E.addPlayer(g, 'p' + i, 'P' + i, 'p' + i, true); E.start(g, 2);
  Object.assign(g, { mode: o.mode || 'contract', contract: o.contract || null, declarer: o.d === undefined ? 0 : o.d, taken: o.taken, whist: o.whist || [null, null, null] });
  if (o.pulka) g.pulka = o.pulka.slice(); if (o.gora) g.gora = o.gora.slice();
  E.scoreHand(g);
  return g;
}
{
  const g = scored({ contract: '6S', taken: [6, 2, 2], whist: [null, 'whist', 'whist'] });
  check('score: 6 made → pulka +2; whists 2 per trick each', g.pulka.join() === '2,0,0' && g.whists[1][0] === 4 && g.whists[2][0] === 4 && g.gora.join() === '0,0,0', g);
  const h = scored({ contract: '7H', taken: [7, 3, 0], whist: [null, 'whist', 'whist'] });
  check('score: 7 made; defenders\' duty (2) met together → no penalty', h.pulka[0] === 4 && h.whists[1][0] === 12 && h.gora.join() === '0,0,0');
  const s = scored({ contract: '6D', taken: [7, 2, 1], whist: [null, 'whist', 'whist'] });
  check('score: duty 4 missed → the whister below half writes the shortfall', s.gora.join() === '0,0,2' && s.whists[1][0] === 4 && s.whists[2][0] === 2, s.gora);
  const f = scored({ contract: '8C', taken: [6, 2, 2], whist: [null, 'whist', 'whist'] });
  check('score: failed by 2 → mountain value × 2, consolation to each whister', f.gora[0] === 12 && f.pulka[0] === 0 && f.whists[1][0] === 12 + 12 && f.whists[2][0] === 24, [f.gora, f.whists]);
  const o = scored({ contract: '6N', taken: [7, 3, 0], whist: [null, 'whist', 'pass'] });
  check('score: open whist → all defenders\' tricks, alone responsible for the duty', o.whists[1][0] === 6 && o.gora[1] === 2 && o.whists[2][0] === 0, [o.whists, o.gora]);
  const p = scored({ mode: 'passed', contract: '9S', taken: [0, 0, 0], whist: [null, 'pass', 'pass'] });
  check('score: both pass → counted as made', p.pulka[0] === 8 && p.gora.join() === '0,0,0');
  const m = scored({ mode: 'misere', contract: 'M', taken: [0, 6, 4] }), mf = scored({ mode: 'misere', contract: 'M', taken: [2, 4, 4] });
  check('score: misère made +10 pulka; failed → 10 per trick in the mountain', m.pulka[0] === 10 && mf.gora[0] === 20 && mf.pulka[0] === 0 && mf.whists[1][0] === 0);
  const r = scored({ mode: 'raspasy', contract: null, taken: [0, 4, 6] });
  check('score: raspasy → mountain per trick, no trick = pulka +1', r.pulka.join() === '1,0,0' && r.gora.join() === '0,4,6');
  const ov = scored({ contract: '8S', taken: [8, 1, 1], whist: [null, 'whist', 'whist'], pulka: [8, 0, 0], gora: [2, 0, 0] });
  check('score: closed pulka → excess cuts own mountain, then 5 whists per point on each', ov.pulka[0] === 10 && ov.gora[0] === 0 && ov.whists[0][1] === 10 && ov.whists[0][2] === 10, [ov.pulka, ov.gora, ov.whists[0]]);
  const st = { gora: [30, 0, 0], whists: [[0, 0, 0], [0, 0, 0], [0, 0, 0]] };
  check('settle: mountain vs the average, 10 whists per point', E.settle(st).join() === '-200,100,100');
  const st2 = { gora: [0, 0, 0], whists: [[0, 40, 0], [0, 0, 0], [10, 0, 0]] };
  check('settle: whists balance', E.settle(st2).join() === '30,-40,10');
}
// ---------------- rules ----------------
function table(hands, talon, dealer) {
  const g = E.newGame(); for (let i = 0; i < 3; i++) E.addPlayer(g, 'p' + i, 'P' + i, 'p' + i, true); E.start(g, 1);
  g.dealer = dealer === undefined ? 2 : dealer; g.players.forEach((p, i) => p.hand = hands[i].slice()); g.talon = talon.slice();
  g.phase = 'bid'; g.turn = (g.dealer + 1) % 3; g.bids = [null, null, null]; g.passed = [false, false, false]; g.high = -1; g.holder = -1;
  return g;
}
const HA = [
  ['AS', 'KS', 'QS', 'JS', 'TS', 'AH', 'KH', '7D', '8D', '7C'],
  ['9S', '8S', 'QH', 'JH', 'TH', '9H', 'AD', 'KD', 'QD', 'AC'],
  ['7S', '8H', '7H', 'JD', 'TD', '9D', 'KC', 'QC', 'JC', 'TC'],
], TAL = ['9C', '8C'];
{ // bidding
  const g = table(HA, TAL);
  check('bid: elder hand (left of the dealer) first', g.turn === 0);
  E.act(g, 'p0', { type: 'bid', bid: '6S' });
  check('bid: must be higher', throws(() => E.act(g, 'p1', { type: 'bid', bid: '6S' })));
  E.act(g, 'p1', { type: 'bid', bid: 'M' });
  check('bid: misère only as the first bid', throws(() => E.act(g, 'p2', { type: 'bid', bid: '6C' })) && true);
  check('bid: after misère only 9+', E.rank('9S') > E.rank('M') && E.rank('8N') < E.rank('M'));
  E.act(g, 'p2', { type: 'pass' });
  check('bid: a regular bidder cannot then say misère', throws(() => E.act(g, 'p0', { type: 'bid', bid: 'M' })));
  E.act(g, 'p0', { type: 'bid', bid: '9S' });
  check('bid: the misère bidder can only pass', throws(() => E.act(g, 'p1', { type: 'bid', bid: '9C' })));
  E.act(g, 'p1', { type: 'pass' });
  check('bid: last bidder wins and takes the talon (shown)', g.phase === 'discard' && g.declarer === 0 && g.players[0].hand.length === 12 && E.view(g, 'p1').talon.join() === TAL.join());
  check('discard: contract at least the bid', throws(() => E.act(g, 'p0', { type: 'discard', cards: ['7D', '8D'], contract: '8N' })));
  E.act(g, 'p0', { type: 'discard', cards: ['7D', '8D'], contract: '9S' });
  check('whist: defenders decide in turn', g.phase === 'whist' && g.turn === 1 && E.view(g, 'p1').discard === null && E.view(g, 'p0').discard.join() === '7D,8D');
  E.act(g, 'p1', { type: 'pass' }); E.act(g, 'p2', { type: 'pass' });
  check('whist: both pass → made without play', g.hand === 2 && g.pulka[0] === 8);
}
{ // all pass → raspasy, talon sets the suit of the first two tricks
  const g = table(HA, TAL);
  ['p0', 'p1', 'p2'].forEach(id => E.act(g, id, { type: 'pass' }));
  check('raspasy: all pass', g.phase === 'play' && g.mode === 'raspasy' && g.turn === 0);
  check('raspasy: the first talon card is shown and sets the suit', E.view(g, 'p1').talon.join() === '9C' && E.legal(g, g.players[0].hand).join() === '7C');
  E.act(g, 'p0', { type: 'play', card: '7C' }); E.act(g, 'p1', { type: 'play', card: 'AC' });
  check('raspasy: follow the talon suit', throws(() => E.act(g, 'p2', { type: 'play', card: '7S' })));
  E.act(g, 'p2', { type: 'play', card: 'TC' });
  check('raspasy: highest of the talon suit takes it', g.taken.join() === '0,1,0' && g.turn === 1);
}
{ // a talon trick nobody can follow goes to nobody
  const g = table(HA, ['9C', '7S'].map(x => x), 2);
  g.players.forEach(p => p.hand = p.hand.filter(c => c[1] !== 'C' && c !== '7S'));
  ['p0', 'p1', 'p2'].forEach(id => E.act(g, id, { type: 'pass' }));
  const n0 = g.turn;
  g.players.forEach(() => { const s = g.turn; E.act(g, g.players[s].id, { type: 'play', card: g.players[s].hand[0] }); });
  check('raspasy: nobody follows → nobody takes it, same leader', g.taken.join() === '0,0,0' && g.tricks === 1 && g.turn === n0);
}
{ // play: follow suit, else trump; open whist
  const g = table(HA, TAL);
  E.act(g, 'p0', { type: 'bid', bid: '6S' }); E.act(g, 'p1', { type: 'pass' }); E.act(g, 'p2', { type: 'pass' });
  E.act(g, 'p0', { type: 'discard', cards: ['9C', '8C'], contract: '6S' });
  E.act(g, 'p1', { type: 'whist' }); E.act(g, 'p2', { type: 'pass' });
  check('open whist: the passer\'s cards are open and played by the whister', g.open === 2 && E.view(g, 'p0').players[2].hand.length === 10 && E.view(g, 'p0').players[1].hand === null);
  E.act(g, 'p0', { type: 'play', card: '7C' });
  E.act(g, 'p1', { type: 'play', card: 'AC' });
  check('open whist: whister acts for the passer', E.actors(g).join() === 'p1' && throws(() => E.act(g, 'p2', { type: 'play', card: 'KC' })));
  E.act(g, 'p1', { type: 'play', card: 'TC' });
  check('trick: highest of the led suit', g.taken.join() === '0,1,0');
  E.act(g, 'p1', { type: 'play', card: 'AD' });
  check('play: void in the led suit → must trump', E.legal(g, g.players[2].hand).every(c => c[1] === 'D') && E.legal(g, ['AH', '7S', 'KH']).join() === '7S');
}
{ // misère: talon not shown, defenders open
  const g = table(HA, TAL);
  E.act(g, 'p0', { type: 'bid', bid: 'M' }); E.act(g, 'p1', { type: 'pass' }); E.act(g, 'p2', { type: 'pass' });
  check('misère: talon not shown', g.phase === 'discard' && E.view(g, 'p1').talon === null);
  E.act(g, 'p0', { type: 'discard', cards: ['AS', 'KS'] });
  const v = E.view(g, 'p0');
  check('misère: no whist, defenders\' cards open', g.phase === 'play' && g.contract === 'M' && v.players[1].hand.length === 10 && v.players[2].hand.length === 10 && E.view(g, 'p1').players[0].hand === null);
}
{ // ten: no whist
  const g = table(HA, TAL);
  E.act(g, 'p0', { type: 'bid', bid: '10N' }); E.act(g, 'p1', { type: 'pass' }); E.act(g, 'p2', { type: 'pass' });
  E.act(g, 'p0', { type: 'discard', cards: ['9C', '8C'], contract: '10N' });
  check('ten: no whist, counted as made', g.hand === 2 && g.pulka[0] === 10);
}
T.done();
