// Hearts: bot games with invariants + unit tests (passing, 2♣ lead, first trick, broken hearts, moon, end).
'use strict';
const T = require('../../../shared/testkit.js')('hearts');
const { E, check, throws } = T;
const K = require('../../../shared/cards.js');

// ---------------- invariants ----------------
let prevScores = null;
function invariant(g, step) {
  if (step === 1) prevScores = null;
  const all = g.trick.map(x => x.c).concat(...g.players.map(p => p.hand), ...g.players.map(p => p.won));
  if (g.phase !== 'over' && (all.length !== 52 || new Set(all).size !== 52)) return 'card count ' + all.length;
  if (g.phase === 'play') {
    const sizes = g.players.map((p, i) => p.hand.length + (g.trick.some(x => x.p === i) ? 1 : 0));
    if (new Set(sizes).size !== 1 || sizes[0] !== 13 - g.tricks) return 'hand sizes ' + sizes;
  }
  const won = g.players.map(p => p.won.length);
  if (won.some(n => n % 4)) return 'won pile not whole tricks';
  const sc = g.players.map(p => p.score);
  if (prevScores && sc.join() !== prevScores.join()) {
    const d = sc.map((s, i) => s - prevScores[i]), sum = d.reduce((a, b) => a + b, 0);
    if (!(sum === 26 || (sum === 78 && d.filter(x => x === 26).length === 3 && d.includes(0)))) return 'hand points do not add up: ' + d;
  }
  prevScores = sc;
  return null;
}
function onEnd(g) {
  prevScores = null;
  if (!g.players.some(p => p.score >= g.options.target)) return 'ended below the target';
  const low = Math.min(...g.players.map(p => p.score));
  if (g.winner && g.players.find(p => p.id === g.winner).score !== low) return 'winner is not the lowest score';
  return null;
}
T.sims({ n: 300, sizes: [4], options: [{ target: 50 }, { target: 100, pass: 'none' }, { target: 50, pass: 'rotate' }], invariant, onEnd, replays: 20 });

// ---------------- unit tests ----------------
function game(hands, options) {
  const g = E.newGame(Object.assign({ pass: 'none' }, options || {}));
  for (let i = 0; i < 4; i++) E.addPlayer(g, 'p' + i, 'P' + i, 'p' + i, true);
  E.start(g, 3);
  if (hands) { g.players.forEach((p, i) => { p.hand = hands[i].slice(); p.won = []; }); g.trick = []; g.tricks = 0; g.broken = false; g.leader = g.turn = g.players.findIndex(p => p.hand.includes('2C')); if (g.turn < 0) g.turn = 0; }
  return g;
}
{ // passing: left, right, across, none
  const g = E.newGame(); for (let i = 0; i < 4; i++) E.addPlayer(g, 'p' + i, 'P' + i, 'p' + i, true); E.start(g, 8);
  check('pass: hand 1 passes left', g.phase === 'pass' && E.passDir(g) === 1 && E.actors(g).length === 4);
  const before = g.players.map(p => p.hand.slice()), give = before.map(h => h.slice(0, 3));
  check('pass: exactly 3 of your cards', throws(() => E.act(g, 'p0', { type: 'pass', cards: give[0].slice(0, 2) })) && throws(() => E.act(g, 'p0', { type: 'pass', cards: [give[1][0], give[0][1], give[0][2]] })));
  g.players.forEach((p, i) => E.act(g, p.id, { type: 'pass', cards: give[i] }));
  check('pass: cards go to the left', give[0].every(c => g.players[1].hand.includes(c)) && give[3].every(c => g.players[0].hand.includes(c)) && g.players.every(p => p.hand.length === 13));
  check('pass: then the 2♣ leads', g.phase === 'play' && g.players[g.turn].hand.includes('2C'));
  const dirs = [2, 3, 4, 5].map(h => E.passDir({ hand: h, options: { pass: 'rotate' } }));
  check('pass: then right, across, none, left', dirs.join() === '3,2,0,1');
}
const H = [
  ['2C', '5C', 'AH', 'KH', 'QS', '3D', '4D', '5D', '6D', '7D', '8D', '9D', 'TD'],
  ['3C', '4C', '2H', '3H', '4H', '5H', '6H', '7H', '8H', '9H', 'TH', 'JH', 'QH'],
  ['6C', '7C', '8C', '9C', 'TC', 'JC', 'QC', 'KC', 'AC', '2S', '3S', '4S', '5S'],
  ['6S', '7S', '8S', '9S', 'TS', 'JS', 'KS', 'AS', '2D', 'JD', 'QD', 'KD', 'AD'],
];
{ // first trick: lead 2♣; no points unless nothing else
  const g = game(H);
  check('first trick: must lead the 2♣', g.turn === 0 && throws(() => E.act(g, 'p0', { type: 'play', card: '5C' })));
  E.act(g, 'p0', { type: 'play', card: '2C' });
  check('follow suit', throws(() => E.act(g, 'p1', { type: 'play', card: '2H' })));
  E.act(g, 'p1', { type: 'play', card: '4C' });
  E.act(g, 'p2', { type: 'play', card: 'AC' });
  check('first trick: no Q♠ when void if you have something else', throws(() => E.act(g, 'p3', { type: 'play', card: 'QS' })) && E.legal(g, g.players[3].hand).every(c => !E.pts(c)));
  E.act(g, 'p3', { type: 'play', card: 'KS' });
  check('trick: highest of the led suit wins and leads', g.turn === 2 && g.players[2].won.length === 4 && g.tricks === 1);
  check('hearts: cannot be led before broken', E.legal(g, ['2H', '3S']).join() === '3S' && E.legal(g, ['2H', '3H']).length === 2);
}
{ // a void first trick with only hearts left may play a heart; hearts break when played
  const g = game([['2C', '3D', '4D', '5D', '6D', '7D', '8D', '9D', 'TD', 'JD', 'QD', 'KD', 'AD'],
    ['2H', '3H', '4H', '5H', '6H', '7H', '8H', '9H', 'TH', 'JH', 'QH', 'KH', 'AH'],
    ['3C', '4C', '5C', '6C', '7C', '8C', '9C', 'TC', 'JC', 'QC', 'KC', 'AC', '2D'],
    ['2S', '3S', '4S', '5S', '6S', '7S', '8S', '9S', 'TS', 'JS', 'QS', 'KS', 'AS']]);
  E.act(g, 'p0', { type: 'play', card: '2C' });
  check('first trick: only hearts → a heart is allowed', E.legal(g, g.players[1].hand).length === 13);
  E.act(g, 'p1', { type: 'play', card: '2H' });
  check('hearts: broken once played', g.broken);
  E.act(g, 'p2', { type: 'play', card: '3C' });
  check('first trick: only spades incl. Q♠ → anything but the queen', !E.legal(g, g.players[3].hand).includes('QS'));
}
// the last trick of a hand: hands of one card each, won piles given, p${lead} leads
function lastTrick(won, last, scores, lead, options) {
  const g = game(null, options);
  g.phase = 'play'; g.tricks = 12; g.trick = [];
  g.players.forEach((p, i) => { p.hand = [last[i]]; p.won = won[i].slice(); p.score = scores[i]; });
  g.turn = lead;
  for (let k = 0; k < 4; k++) E.act(g, g.players[g.turn].id, { type: 'play', card: g.players[g.turn].hand[0] });
  return g;
}
const D = K.deck(52), PTS = D.filter(c => c[1] === 'H' || c === 'QS'), LAST = ['AC', '2C', '3C', '4C'];
const REST = D.filter(c => !PTS.includes(c) && !LAST.includes(c));
check('points: hearts 1, Q♠ 13', E.points(['QS', '2H', 'AH', 'KS']) === 15);
{ // normal hand: points as taken
  const g = lastTrick([PTS.slice(0, 7), PTS.slice(7), REST.slice(0, 20), REST.slice(20)], LAST, [0, 0, 0, 0], 0);
  check('score: everyone gets the points they took', g.lastHand.add.join() === [E.points(PTS.slice(0, 7)), E.points(PTS.slice(7)), 0, 0].join() && g.players[1].score === E.points(PTS.slice(7)), g.lastHand);
}
{ // shooting the moon
  const g = lastTrick([PTS, [], REST.slice(0, 20), REST.slice(20)], LAST, [0, 0, 0, 0], 0);
  check('moon: all 26 → everyone else gets 26', g.lastHand.moon === 'p0' && g.players.map(p => p.score).join() === '0,26,26,26', g.lastHand);
}
{ // the end: someone reaches the target → lowest score wins
  const g = lastTrick([PTS.slice(1), [], REST.slice(0, 20), REST.slice(20)], ['2C', '3C', PTS[0], '4C'], [10, 20, 30, 49], 0, { target: 50 });
  check('end: target reached → lowest score wins', g.phase === 'over' && g.winner === 'p1' && g.results[0].id === 'p1' && g.results[3].score >= 50, g.results);
}
{ // view hides hands and passes
  const g = E.newGame(); for (let i = 0; i < 4; i++) E.addPlayer(g, 'p' + i, 'P' + i, 'p' + i, true); E.start(g, 8);
  E.act(g, 'p1', { type: 'pass', cards: g.players[1].hand.slice(0, 3) });
  const v = E.view(g, 'p0');
  check('view: own hand only; who passed but not what', v.players[0].hand.length === 13 && v.players[1].hand === null && v.passed.join() === 'p1' && v.myPass === null);
}
T.done();
