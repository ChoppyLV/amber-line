// Crazy Eights: bot games with invariants + unit tests (matching, eights, drawing, house rules, reshuffle, end).
'use strict';
const T = require('../../../shared/testkit.js')('crazyeights');
const { E, check, throws } = T;
const K = require('../../../shared/cards.js');

// ---------------- invariants ----------------
let before = null;   // top card + suit before the last action, to check each play was legal
function invariant(g, step) {
  const all = g.stock.concat(g.discard, ...g.players.map(p => p.hand));
  if (all.length !== 52) return 'card count ' + all.length;
  if (new Set(all).size !== 52) return 'duplicate cards';
  if (!K.SUITS.includes(g.suit)) return 'no current suit';
  if (g.pending < 0 || g.pending % 2) return 'bad pending draw ' + g.pending;
  if (g.options.twos === 'off' && g.pending) return 'draw-2 while twos are plain';
  const t = g.discard[g.discard.length - 1];
  if (step > 1 && before && t !== before.top && before.discard <= g.discard.length) {
    if (t[0] !== '8' && t[0] !== before.top[0] && t[1] !== before.suit) return `${t} played on ${before.top} / ${before.suit}`;
    if (t[0] !== '8' && g.suit !== t[1]) return 'suit does not follow the card';
  }
  before = { top: t, suit: g.suit, discard: g.discard.length };
  return null;
}
function onEnd(g) {
  before = null;
  const out = g.players.filter(p => !p.hand.length);
  if (out.length > 1) return 'more than one player went out';
  if (out.length === 1 && g.winner !== out[0].id) return 'the player who went out did not win';
  if (g.results.length !== g.players.length) return 'results do not list everyone';
  if (g.results.some(r => r.score !== E.handPoints(g.players.find(p => p.id === r.id).hand))) return 'penalty points wrong';
  return null;
}
const opts = [{}, { twos: 'draw2', queens: 'skip', aces: 'reverse' }, { twos: 'stack', queens: 'skip', aces: 'reverse' }, { twos: 'stack' }];
T.sims({ n: 400, sizes: [2, 3, 4, 5, 6], options: opts, invariant: (g, s) => { if (s === 1) before = null; return invariant(g, s); }, onEnd });

// ---------------- unit tests ----------------
// a game with set hands, top card and stock; turn = p0
function table(hands, topCard, options, stock) {
  const g = E.newGame(options);
  hands.forEach((h, i) => E.addPlayer(g, 'p' + i, 'P' + i, 'p' + i, true));
  E.start(g, 9);
  const used = new Set([].concat(...hands, [topCard], stock || []));
  g.players.forEach((p, i) => p.hand = hands[i].slice());
  g.discard = K.deck(52).filter(c => !used.has(c)).concat([topCard]);
  g.stock = stock ? stock.slice() : [];
  if (!stock) { g.stock = g.discard.splice(0, 10); }
  g.suit = topCard[1]; g.turn = 0; g.dir = 1; g.pending = 0; g.drew = null; g.passes = 0;
  return g;
}
{ // matching
  const g = table([['5H', '7S', '8C', '9D'], ['2C', '3C']], '7H');
  check('match: wrong rank and suit is illegal', throws(() => E.act(g, 'p0', { type: 'play', card: '9D' })));
  check('match: only your turn', throws(() => E.act(g, 'p1', { type: 'play', card: '2C' })));
  check('match: same suit', E.canPlay(g, '5H') && E.canPlay(g, '7S') && !E.canPlay(g, '9D'));
  check('eight: needs a suit', throws(() => E.act(g, 'p0', { type: 'play', card: '8C' })));
  E.act(g, 'p0', { type: 'play', card: '8C', suit: 'D' });
  check('eight: names the suit', g.suit === 'D' && g.turn === 1);
  check('eight: named suit counts, not the eight\'s suit', !E.canPlay(g, '3C') && E.canPlay(g, '9D') && E.canPlay(g, '8S'));
}
{ // drawing: draw one, then play only that card or pass
  const g = table([['5C', '9D'], ['2C', '7S']], '7H', {}, ['4S', '7D']);
  check('pass: not before drawing', throws(() => E.act(g, 'p0', { type: 'pass' })));
  E.act(g, 'p0', { type: 'draw' });
  check('draw: takes the top of the stock', g.players[0].hand.includes('7D') && g.drew === '7D');
  check('draw: only once', throws(() => E.act(g, 'p0', { type: 'draw' })));
  E.act(g, 'p0', { type: 'play', card: '7D' });
  check('draw: may play the drawn card', g.discard[g.discard.length - 1] === '7D' && g.turn === 1);
  E.act(g, 'p1', { type: 'draw' });
  check('draw: other cards cannot be played after drawing', E.canPlay(g, '7S') && throws(() => E.act(g, 'p1', { type: 'play', card: '7S' })));
  E.act(g, 'p1', { type: 'pass' });
  check('pass: after drawing ends the turn', g.turn === 0 && g.drew === null);
}
{ // reshuffle the discard pile when the stock is empty
  const g = table([['5C'], ['2C']], '7H', {}, []);
  g.discard = ['3S', '4S', '7H'];
  E.act(g, 'p0', { type: 'draw' });
  check('reshuffle: discard (minus top) becomes the stock', g.discard.length === 1 && g.discard[0] === '7H' && g.stock.length === 1 && g.players[0].hand.length === 2);
}
{ // draw 2 (no stacking)
  const g = table([['2H', '9C'], ['2S', '3C', '4C'], ['5C', '6C']], '7H', { twos: 'draw2' }, ['AS', 'KS', 'QS', 'JS']);
  E.act(g, 'p0', { type: 'play', card: '2H' });
  check('draw2: next player cannot answer with a 2', !E.canPlay(g, '2S') && throws(() => E.act(g, 'p1', { type: 'play', card: '2S' })));
  E.act(g, 'p1', { type: 'draw' });
  check('draw2: draws 2 and misses the turn', g.players[1].hand.length === 5 && g.turn === 2 && g.pending === 0);
}
{ // stacking twos
  const g = table([['2H', '9C'], ['2S', '3C'], ['5C', '6C']], '7H', { twos: 'stack' }, ['AS', 'KS', 'QS', 'JS', 'TS']);
  E.act(g, 'p0', { type: 'play', card: '2H' });
  check('stack: only a 2 may answer', !E.canPlay(g, '3C') && E.canPlay(g, '2S'));
  E.act(g, 'p1', { type: 'play', card: '2S' });
  check('stack: penalty grows to 4', g.pending === 4 && g.turn === 2);
  check('stack: cannot pass a penalty', throws(() => E.act(g, 'p2', { type: 'pass' })));
  E.act(g, 'p2', { type: 'draw' });
  check('stack: draws 4', g.players[2].hand.length === 6 && g.turn === 0);
}
{ // skip and reverse
  const g = table([['QH', '9C'], ['3C', '4C'], ['5C', '6C'], ['7C', '8D']], '7H', { queens: 'skip', aces: 'reverse' });
  E.act(g, 'p0', { type: 'play', card: 'QH' });
  check('skip: queen skips the next player', g.turn === 2);
  g.players[2].hand.push('AH');
  E.act(g, 'p2', { type: 'play', card: 'AH' });
  check('reverse: ace turns the direction', g.dir === -1 && g.turn === 1);
  const h = table([['AH', '9C'], ['3C', '4C']], '7H', { aces: 'reverse' });
  E.act(h, 'p0', { type: 'play', card: 'AH' });
  check('reverse: with 2 players it is a skip', h.turn === 0);
  const plain = table([['QH', '9C'], ['3C', '4C'], ['5C']], '7H');
  E.act(plain, 'p0', { type: 'play', card: 'QH' });
  check('house rules off: a queen is plain', plain.turn === 1);
}
{ // going out + penalty points
  const g = table([['5H'], ['8C', 'KD', 'AS', '7C'], ['TC', '2D']], '7H');
  E.act(g, 'p0', { type: 'play', card: '5H' });
  check('end: emptying the hand wins', g.phase === 'over' && g.winner === 'p0');
  const r = Object.fromEntries(g.results.map(x => [x.id, x]));
  check('end: penalty points (8=50, K=10, A=1, pips)', r.p1.score === 68 && r.p2.score === 12 && r.p0.score === 0, g.results);
  check('end: places', r.p0.place === 1 && r.p2.place === 2 && r.p1.place === 3);
}
{ // blocked: nothing to draw and nobody plays for a lap
  const g = table([['9C', 'KC'], ['3C']], '7H', {}, []);
  g.discard = ['7H'];
  check('blocked: cannot draw from nothing', throws(() => E.act(g, 'p0', { type: 'draw' })));
  E.act(g, 'p0', { type: 'pass' }); E.act(g, 'p1', { type: 'pass' });
  check('blocked: a lap of passes ends the hand; fewest points wins', g.phase === 'over' && g.winner === 'p1' && !g.players.some(p => !p.hand.length));
}
{ // view hides hands and the stock
  const g = table([['5H', '9C'], ['3C', '4C']], '7H');
  const v = E.view(g, 'p0');
  check('view: own hand only', v.players[0].hand.length === 2 && v.players[1].hand === null && v.players[1].count === 2 && !('stockCards' in v) && typeof v.stock === 'number');
  check('view: canPlay works on a view', E.canPlay(v, '5H') && !E.canPlay(v, '9C'));
}
T.done();
