// Texas Hold'em: bot games with invariants + unit tests for hand ranking, side pots, splits, blinds, raises.
'use strict';
const T = require('../../../shared/testkit.js')('holdem');
const { E, B, check, throws } = T;
const K = require('../../../shared/cards.js');
B.CFG.samples = 14;   // faster bot for the games below

// ---------------- invariants ----------------
function invariant(g) {
  const chips = g.players.reduce((s, p) => s + p.chips + p.total, 0);
  if (chips !== g.players.length * g.options.stack) return 'chips not conserved: ' + chips;
  if (g.players.some(p => p.chips < 0 || p.bet < 0 || p.bet > p.total)) return 'negative chips or bet';
  if (g.phase === 'play') {
    const cards = g.deck.concat(g.board, ...g.players.map(p => p.cards));
    if (cards.length !== 52 || new Set(cards).size !== 52) return 'cards not conserved';
    const maxBet = Math.max(...g.players.map(p => p.bet));
    if (maxBet > g.bet) return 'someone bet more than the current bet';
    if (g.street === 'end') { if (g.turn !== -1 || g.players.some(p => p.bet)) return 'pause with a turn or bets'; return null; }
    const t = g.players[g.turn];
    if (!t || t.folded || t.allIn) return 'turn on a player who cannot act';
    if ({ preflop: 0, flop: 3, turn: 4, river: 5 }[g.street] !== g.board.length) return 'board size wrong for ' + g.street;
    if (g.players.some(p => p.chips === 0 && !p.allIn && !p.folded)) return 'a player with no chips is still acting';
  }
  return null;
}
function onEnd(g) {
  const rich = g.players.filter(p => p.chips > 0);
  if (rich.length !== 1 || rich[0].id !== g.winner) return 'winner does not hold all the chips';
  if (rich[0].chips !== g.players.length * g.options.stack) return 'winner chips wrong';
  if (g.results.length !== g.players.length || new Set(g.results.map(r => r.place)).size !== g.players.length) return 'results/places wrong';
  return null;
}
T.sims({ n: 300, sizes: [2, 3, 4, 5, 6, 7, 8, 2, 3], options: [{ stack: 500, blinds: 5 }, { stack: 1000, blinds: 10 }, { stack: 500, blinds: 5 }], invariant, onEnd, maxSteps: 60000, replays: 20 });

// ---------------- hand ranking ----------------
const ev = s => E.evaluate(s.split(' '));
const beats = (a, b) => E.compare(ev(a).rank, ev(b).rank) > 0, ties = (a, b) => E.compare(ev(a).rank, ev(b).rank) === 0;
check('rank: names', ev('AS KS QS JS TS 2D 3C').name === 'Royal flush' && ev('9H 8H 7H 6H 5H AS AD').name === 'Straight flush' && ev('2C 2D 2H 2S 9D 9C 3C').name === 'Four of a kind'
  && ev('3C 3D 3H 9S 9D 2C 4H').name === 'Full house' && ev('2H 7H 9H JH KH AS AD').name === 'Flush' && ev('5C 6D 7H 8S 9D KC KD').name === 'Straight'
  && ev('QC QD QH 2S 7D 9C 3H').name === 'Three of a kind' && ev('QC QD 7H 7S 2D 9C 3H').name === 'Two pair' && ev('QC QD 7H 8S 2D 9C 3H').name === 'Pair' && ev('AC QD 7H 8S 2D 9C 3H').name === 'High card');
check('rank: category order', beats('9H 8H 7H 6H 5H 2C 3D', '2C 2D 2H 2S 9D 9C 3C') && beats('2C 2D 2H 2S 9D 9C 3C', '3C 3D 3H 9S 9D 2C 4H') && beats('3C 3D 3H 9S 9D 2C 4H', '2H 7H 9H JH KH AS AD')
  && beats('2H 7H 9H JH KH AS AD', '5C 6D 7H 8S 9D KC KD') && beats('5C 6D 7H 8S 9D KC KD', 'QC QD QH 2S 7D 9C 3H') && beats('QC QD QH 2S 7D 9C 3H', 'AC AD 7H 7S 2D 9C 3H'));
check('rank: wheel is the lowest straight', ev('AS 2D 3C 4H 5S KD KC').rank.join() === '4,5' && beats('2S 3D 4C 5H 6S KD KC', 'AS 2D 3C 4H 5S KD KC'));
check('rank: ace-high straight', ev('TS JD QC KH AS 2D 3C').rank.join() === '4,14');
check('rank: no straight around the corner', ev('QS KD AC 2H 3S 8D 7C').name === 'High card');
check('rank: kickers decide a pair', beats('AS AD KC 9H 2S 3D 7C', 'AH AC QC 9D 2D 3S 7H'));
check('rank: two pair uses the best kicker (three pairs on board)', ev('AS AD KC KH QS QD 2C').rank.join() === '2,14,13,12');
check('rank: full house from two trips takes the higher trips', ev('9S 9D 9C 4H 4S 4D 2C').rank.join() === '6,9,4');
check('rank: flush compares all five cards', beats('AH JH 9H 6H 3H 2C 2D', 'AD JD 9D 6D 2D KC KS'));
check('rank: a flush beats a straight in the same seven cards', ev('2H 7H 9H JH KH TC QD').name === 'Flush');
check('rank: board plays → split', ties('2C 3D AS KS QH JD TC', '4C 5D AS KS QH JD TC'));
check('describe: hands in words', E.describe(ev('2H 7H 9H JH AH KS KD').rank) === 'Flush, ace high' && E.describe(ev('KC KD 9H 9S 2D 3C 4H').rank) === 'Two pair, kings and nines' && E.describe(ev('6C 6D 9H 8S 2D 3C 4H').rank) === 'Pair of sixes'
  && E.describe(ev('AS 2D 3C 4H 5S KD 9C').rank) === 'Straight, five high' && E.describe(ev('AC QD 7H 8S 2D 9C 3H').rank) === 'Ace high' && E.describe(ev('3C 3D 3H 9S 9D 2C 4H').rank) === 'Full house, threes over nines' && E.describe(ev('AS KS QS JS TS 2D 3C').rank) === 'Royal flush');
check('rank: quads kicker', beats('7C 7D 7H 7S AD 2C 3C', '7C 7D 7H 7S KD 2C 3C'));

// ---------------- pots ----------------
const P = (total, folded) => ({ total, folded: !!folded });
{
  const ps = E.pots([P(100), P(300), P(300), P(50, true)]);
  check('pots: main + side pot', ps.length === 2 && ps[0].amount === 350 && ps[0].eligible.join() === '0,1,2' && ps[1].amount === 400 && ps[1].eligible.join() === '1,2', ps);
  const q = E.pots([P(50), P(200), P(500), P(500)]);
  check('pots: three levels', q.length === 3 && q[0].amount === 200 && q[1].amount === 450 && q[2].amount === 600 && q[2].eligible.join() === '2,3', q);
  const u = E.pots([P(500), P(200)]);
  check('pots: an uncalled bet goes back (own pot)', u.length === 2 && u[1].amount === 300 && u[1].eligible.join() === '0');
  const d = E.pots([P(400, true), P(200), P(200)]);
  check('pots: a folded player\'s money is dead money in the pot', d.length === 1 && d[0].amount === 800 && d[0].eligible.join() === '1,2', d);
}
// ---------------- table scenarios ----------------
// players p0..pn-1 with set chips; deck set so hole cards / board are known (deal: 2 rounds from the left of the button)
function table(chips, opts) {
  const g = E.newGame(Object.assign({ stack: 1000, blinds: 0 }, opts || {}));
  chips.forEach((c, i) => E.addPlayer(g, 'p' + i, 'P' + i, 'p' + i, true));
  E.start(g, 1);
  return g;
}
// put fixed cards in place for the current hand
function rig(g, hands, board) {
  const used = new Set([].concat(...Object.values(hands), board));
  g.players.forEach((p, i) => { if (hands[i]) p.cards = hands[i].slice(); });
  hands = Object.values(hands);
  g.deck = K.deck(52).filter(c => !used.has(c)).concat(board.slice().reverse());
}
{ // heads-up: button = small blind, acts first pre-flop, last after
  const g = table([1000, 1000]);
  const d = g.dealer, o = 1 - d;
  check('heads-up: button posts the small blind', g.players[d].bet === 10 && g.players[o].bet === 20);
  check('heads-up: button acts first pre-flop', g.turn === d);
  E.act(g, 'p' + d, { type: 'call' });
  check('heads-up: big blind gets the option', g.turn === o && g.street === 'preflop');
  check('raise: below the minimum is refused', throws(() => E.act(g, 'p' + o, { type: 'raise', to: 30 })));
  E.act(g, 'p' + o, { type: 'check' });
  check('heads-up: big blind acts first after the flop', g.street === 'flop' && g.board.length === 3 && g.turn === o);
}
{ // 3 players: blinds, min raise, re-raise
  const g = table([1000, 1000, 1000]);
  const d = g.dealer, sb = (d + 1) % 3, bb = (d + 2) % 3;
  check('blinds: the two players after the button', g.players[sb].bet === 10 && g.players[bb].bet === 20 && g.turn === d);
  check('check: not allowed facing a bet', throws(() => E.act(g, 'p' + d, { type: 'check' })));
  E.act(g, 'p' + d, { type: 'raise', to: 60 });
  check('raise: min re-raise is the last raise size', throws(() => E.act(g, 'p' + sb, { type: 'raise', to: 90 })) && g.minRaise === 40);
  E.act(g, 'p' + sb, { type: 'raise', to: 100 });
  E.act(g, 'p' + bb, { type: 'fold' });
  E.act(g, 'p' + d, { type: 'call' });
  check('street: flop after everyone matched', g.street === 'flop' && g.players.every(p => p.bet === 0) && g.turn === sb);
  E.act(g, 'p' + sb, { type: 'check' }); E.act(g, 'p' + d, { type: 'raise', to: 50 });
  E.act(g, 'p' + sb, { type: 'fold' });
  check('fold: last player wins the pot', g.hand === 1 && g.street === 'end' && g.last.fold && g.last.pots[0].amount === 270 && g.players[d].chips + g.players[d].bet === 1000 + 120, [g.last, g.players[d]]);
}
{ // an all-in for less than a full raise does not reopen the betting
  const g = table([1000, 1000, 1000]);
  const d = g.dealer, sb = (d + 1) % 3, bb = (d + 2) % 3;
  g.players[sb].chips = 120;                    // sb has 130 in total
  E.act(g, 'p' + d, { type: 'raise', to: 100 });  // raise of 80
  E.act(g, 'p' + sb, { type: 'allin' });          // to 130: only +30
  E.act(g, 'p' + bb, { type: 'call' });
  check('short all-in: the raiser may only call or fold', g.turn === d && throws(() => E.act(g, 'p' + d, { type: 'raise', to: 300 })));
  E.act(g, 'p' + d, { type: 'call' });
  check('short all-in: betting goes on to the flop', g.street === 'flop');
}
{ // side pots at a showdown: short stack wins the main pot, a bigger stack the side pot
  const g = table([1000, 1000, 1000]);
  const d = g.dealer, sb = (d + 1) % 3, bb = (d + 2) % 3;
  g.players[d].chips = 200;
  rig(g, { [d]: ['AS', 'AD'], [sb]: ['KS', 'KD'], [bb]: ['2C', '7H'] }, ['3S', '8D', '9C', 'JH', '4D']);
  E.act(g, 'p' + d, { type: 'allin' });        // 200
  E.act(g, 'p' + sb, { type: 'raise', to: 600 });
  E.act(g, 'p' + bb, { type: 'call' });         // bb 600
  // no betting left between sb and bb? they still can bet: check it down
  while (g.street !== 'end') { const t = g.players[g.turn]; E.act(g, t.id, { type: 'check' }); }
  const pts = g.last.pots;
  check('side pot: main pot to the short all-in (aces)', pts[0].amount === 600 && pts[0].winners.join() === 'p' + d, pts);
  check('side pot: side pot to the kings', pts[1].amount === 800 && pts[1].winners.join() === 'p' + sb, pts);
  const after = g.players.map(p => p.chips + p.bet);   // the next hand has posted its blinds
  check('side pot: chips paid out', after[d] === 600 && after[sb] === 1200 && after[bb] === 400, after);
}
{ // split pot with an odd chip: goes to the first winner left of the button
  const g = table([1000, 1000, 1000]);
  const d = g.dealer, sb = (d + 1) % 3, bb = (d + 2) % 3;
  rig(g, { [d]: ['2C', '3D'], [sb]: ['2D', '3C'], [bb]: ['7S', '8S'] }, ['AS', 'KD', 'QH', 'JC', 'TD']);
  E.act(g, 'p' + d, { type: 'call' }); E.act(g, 'p' + sb, { type: 'call' }); E.act(g, 'p' + bb, { type: 'check' });
  // make the pot odd: bb's money is 21
  while (g.street !== 'end') { const t = g.players[g.turn]; E.act(g, t.id, { type: 'check' }); }
  check('split: board plays, everyone splits', g.last.pots[0].winners.length === 3 && g.players.every(p => p.chips + p.bet === 1000), g.last);
  const h = table([1000, 1000, 1000]);
  const d2 = h.dealer, s2 = (d2 + 1) % 3, b2 = (d2 + 2) % 3;
  rig(h, { [d2]: ['2C', '3D'], [s2]: ['2D', '3C'], [b2]: ['7S', '8C'] }, ['AS', 'KD', 'QH', '4C', '9D']);
  h.players[b2].chips -= 1; h.players[b2].bet += 1; h.players[b2].total += 1; h.bet = 21; h.minRaise = 20;   // pot with an odd chip
  E.act(h, 'p' + d2, { type: 'call' }); E.act(h, 'p' + s2, { type: 'call' }); E.act(h, 'p' + b2, { type: 'check' });
  while (h.street !== 'end') { const t = h.players[h.turn]; E.act(h, t.id, { type: t.id === 'p' + b2 ? 'fold' : 'check' }); }   // bb folds on the flop: 63 in the pot
  const w = h.last.pots[0];
  check('split: two winners, odd chip to the first left of the button', w.amount === 63 && w.winners.join() === ['p' + s2, 'p' + d2].join() && h.players[s2].chips + h.players[s2].bet === 1000 - 21 + 32 && h.players[d2].chips + h.players[d2].bet === 1000 - 21 + 31, [w, h.players.map(p => p.chips + p.bet)]);
}
{ // the end: last player with chips wins; places by bust order
  const g = table([1000, 1000]);
  const d = g.dealer, o = 1 - d;
  rig(g, { [d]: ['AS', 'AD'], [o]: ['2C', '7H'] }, ['3S', '8D', '9C', 'JH', '4D']);
  E.act(g, 'p' + d, { type: 'allin' }); E.act(g, 'p' + o, { type: 'call' });
  check('end: all-in and called → board runs out, winner takes all', g.phase === 'over' && g.winner === 'p' + d && g.results[1].id === 'p' + o && g.last.board.length === 5);
}
{ // view hides hole cards; showdown shows them in last
  const g = table([1000, 1000, 1000]);
  const v = E.view(g, 'p0');
  check('view: own cards only', v.players[0].cards.length === 2 && v.players[1].cards === null && v.players[1].count === 2 && !('deck' in v));
  check('blinds: levels rise', E.blinds({ hand: 11, options: { stack: 1000, blinds: 10 } }).sb === 15 && E.blinds({ hand: 99, options: { stack: 1000, blinds: 0 } }).sb === 10);
}
{ // the pause between hands: shown cards stay, deal starts the next hand; any action in the pause deals first
  const g = table([1000, 1000, 1000]);
  const d = g.dealer, sb = (d + 1) % 3, bb = (d + 2) % 3;
  rig(g, { [d]: ['AS', 'AD'], [sb]: ['KS', 'KD'], [bb]: ['2C', '7H'] }, ['3S', '8D', '9C', 'JH', '4D']);
  E.act(g, 'p' + d, { type: 'raise', to: 60 });
  check('last action: raise to 60, blinds as SB/BB', E.view(g, 'p0').players[d].act === 'Raise to 60' && E.view(g, 'p0').players[sb].act === 'SB 10' && E.view(g, 'p0').players[bb].act === 'BB 20');
  E.act(g, 'p' + sb, { type: 'call' });
  check('last action: call', E.view(g, 'p0').players[sb].act === 'Call 50');
  E.act(g, 'p' + bb, { type: 'fold' });
  const v1 = E.view(g, 'p0');
  check('last action: a new street clears it, a fold stays', v1.players[bb].act === 'Fold' && v1.players[d].act === '' && v1.players[sb].act === '', v1.players.map(p => p.act));
  check('view: collected pots in the middle, bets in front', v1.pots.length === 1 && v1.pots[0].amount === 140 && v1.pot === 140 && v1.players.every(p => p.bet === 0), v1.pots);
  while (g.street !== 'end') { const t = g.players[g.turn]; E.act(g, t.id, { type: 'check' }); }
  const v = E.view(g, 'p' + bb);
  check('pause: hand stays, nobody to act in the view, shown cards visible to everyone', g.hand === 1 && v.pause && v.actors.length === 0 && v.players[d].cards.join() === 'AS,AD' && v.players[sb].cards.join() === 'KS,KD' && v.players[bb].cards.join() === '2C,7H');
  const v2 = E.view(g, 'p' + d);
  check('pause: a folded hand stays hidden from the others', v2.players[bb].cards === null);
  check('pause: won chips per winner', g.last.won['p' + d] === 140 && Object.keys(g.last.won).length === 1, g.last.won);
  throws('deal: refused while a hand runs', () => { const h = table([1000, 1000]); E.act(h, 'p0', { type: 'deal' }); });
  E.act(g, 'p' + sb, { type: 'deal' });
  check('deal: next hand, new button, cards hidden again', g.hand === 2 && g.street === 'preflop' && g.dealer === sb && E.view(g, 'p' + bb).players[d].cards === null);
  const h = table([1000, 1000]);
  E.act(h, 'p' + h.dealer, { type: 'fold' });
  const seq = h.seq, o = 'p' + ((h.dealer + 1) % 2); E.act(h, o, { type: 'call' });   // heads-up: the new button acts first
  check('pause: an action in the pause deals first (old records)', h.hand === 2 && h.street === 'preflop' && h.seq === seq + 1 && h.players.find(p => p.id === o).lastAct.t === 'call');
}
T.done();
