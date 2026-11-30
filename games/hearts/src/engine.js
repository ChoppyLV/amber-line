// Hearts (4 players), 52 cards, no trumps. Pure, host-authoritative engine on shared/core.js + shared/cards.js.
// view() hides other players' hands and the cards passed to them.
//
// Each hand: 13 cards each. Before play everyone passes 3 cards — to the left, then right, then across, then
// no pass, and round again (lobby option: never pass). The holder of the 2♣ leads it to the first trick.
// Follow suit if you can; otherwise play anything — except that on the first trick you may not play a heart
// or the Q♠ unless you have nothing else. Hearts may not be led until a heart has been played ("broken"),
// unless you hold only hearts. The highest card of the led suit wins the trick and leads next.
// Points: every heart 1, the Q♠ 13. Taking all 26 = "shooting the moon": everyone else gets 26 instead.
// When someone reaches the target (100, or 50 by option) at the end of a hand, the lowest score wins.
const Engine = (function () {
  'use strict';
  const C = typeof Core !== 'undefined' ? Core : require('../../../shared/core.js');
  const K = typeof Cards !== 'undefined' ? Cards : require('../../../shared/cards.js');
  const MIN_PLAYERS = 4, MAX_PLAYERS = 4;
  const OPTIONS = [
    { key: 'target', label: 'Game to', values: [[100, '100 points', 'The game ends when someone reaches 100'], [50, '50 points', 'A shorter game']], def: 100 },
    { key: 'pass', label: 'Passing', values: [['rotate', 'Left, right, across, none', 'Pass 3 cards before each hand, the direction rotating'], ['none', 'No passing', 'Play the cards you are dealt']], def: 'rotate' },
  ];
  const DIRS = [1, 3, 2, 0];             // seats to the left, right (= 3 to the left), across, none
  const DIR_NAME = { 1: 'left', 3: 'right', 2: 'across', 0: 'none' };

  const newGame = options => C.base(OPTIONS, options, { hand: 0, trick: [], leader: 0, turn: 0, broken: false, tricks: 0, passes: {}, received: {}, lastTrick: null, lastHand: null });
  const addPlayer = (g, id, name, token, bot) => C.addPlayer(g, id, name, token, bot, MAX_PLAYERS, () => ({ hand: [], won: [], score: 0 }));
  const rematch = g => C.rematch(g, newGame, addPlayer);

  const pts = c => c === 'QS' ? 13 : c[1] === 'H' ? 1 : 0;
  const points = cards => cards.reduce((s, c) => s + pts(c), 0);
  const passDir = g => g.options.pass === 'none' ? 0 : DIRS[(g.hand - 1) % 4];
  // cards player i may play now (works on a view too: needs trick, broken, tricks and the hand)
  function legal(g, hand) {
    const lead = g.trick.length ? g.trick[0].c[1] : null, first = g.tricks === 0;
    if (!lead) {
      if (first) return hand.includes('2C') ? ['2C'] : hand.slice();
      if (!g.broken) { const nh = hand.filter(c => c[1] !== 'H'); if (nh.length) return nh; }
      return hand.slice();
    }
    let ok = K.follow(hand, lead);
    if (first && ok[0][1] !== lead) { const safe = ok.filter(c => !pts(c)); if (safe.length) ok = safe; else { const nh = ok.filter(c => c[1] !== 'H'); if (nh.length) ok = nh; } }
    return ok;
  }

  function deal(g) {
    g.hand++;
    const deck = C.shuffle(g, K.deck(52));
    g.players.forEach((p, i) => { p.hand = deck.slice(i * 13, i * 13 + 13); p.won = []; });
    g.trick = []; g.broken = false; g.tricks = 0; g.passes = {}; g.received = {};
    const d = passDir(g);
    if (d) { g.phase = 'pass'; C.log(g, `Hand ${g.hand}: pass 3 cards ${DIR_NAME[d]}.`); }
    else { C.log(g, `Hand ${g.hand}: no passing.`); beginPlay(g); }
  }
  function beginPlay(g) {
    g.phase = 'play';
    g.leader = g.turn = g.players.findIndex(p => p.hand.includes('2C'));
    C.log(g, `${g.players[g.turn].name} leads the 2♣.`);
  }
  function start(g, seed) {
    if (g.phase !== 'lobby') throw new Error('Already started');
    if (g.players.length !== 4) throw new Error('Hearts needs exactly 4 players');
    C.seedGame(g, seed);
    deal(g);
  }
  function actors(g) {
    if (g.phase === 'pass') return g.players.filter(p => !g.passes[p.id]).map(p => p.id);
    if (g.phase === 'play') return [g.players[g.turn].id];
    return [];
  }
  function endHand(g) {
    const took = g.players.map(p => points(p.won));
    const moon = took.indexOf(26);
    const add = moon >= 0 ? took.map((x, i) => i === moon ? 0 : 26) : took;
    g.players.forEach((p, i) => p.score += add[i]);
    g.lastHand = { hand: g.hand, took, add, moon: moon >= 0 ? g.players[moon].id : null };
    C.log(g, moon >= 0 ? `${g.players[moon].name} shoots the moon! Everyone else gets 26.` : `Hand ${g.hand}: ${g.players.map((p, i) => `${p.name} +${add[i]}`).join(', ')}.`);
    if (g.players.some(p => p.score >= g.options.target)) return finish(g);
    deal(g);
  }
  function finish(g) {
    g.phase = 'over';
    const rows = g.players.map(p => ({ id: p.id, name: p.name, score: p.score })).sort((a, b) => a.score - b.score);
    let place = 0; g.results = rows.map((r, k) => { if (k === 0 || r.score !== rows[k - 1].score) place = k + 1; return Object.assign(r, { place }); });
    const tied = rows[1].score === rows[0].score;
    g.winner = tied ? null : rows[0].id;
    g.resultText = tied ? `A tie for the lowest score (${rows[0].score})!` : `${rows[0].name} wins with ${rows[0].score} points!`;
    C.log(g, g.resultText);
  }

  function act(g, pid, a) {
    if (C.lobbyAct(g, pid, a, OPTIONS, MAX_PLAYERS, addPlayer)) return;
    const p = C.player(g, pid), i = g.players.indexOf(p);
    if (g.phase === 'pass') {
      if (a.type !== 'pass') throw new Error('Choose 3 cards to pass');
      if (g.passes[pid]) throw new Error('You already passed');
      const cards = Array.isArray(a.cards) ? a.cards : [];
      if (cards.length !== 3 || new Set(cards).size !== 3 || !cards.every(c => p.hand.includes(c))) throw new Error('Choose 3 cards from your hand');
      g.passes[pid] = cards.slice();
      if (g.players.every(q => g.passes[q.id])) {
        const d = passDir(g);
        g.players.forEach((q, k) => { q.hand = q.hand.filter(c => !g.passes[q.id].includes(c)); });
        g.players.forEach((q, k) => { const to = g.players[(k + d) % 4]; to.hand.push(...g.passes[q.id]); g.received[to.id] = g.passes[q.id].slice(); });
        C.log(g, 'Cards passed.');
        beginPlay(g);
      }
    } else if (g.phase === 'play') {
      if (a.type !== 'play') throw new Error('Play a card');
      if (i !== g.turn) throw new Error('Not your turn');
      const c = a.card;
      if (!p.hand.includes(c)) throw new Error('Choose a card from your hand');
      if (!legal(g, p.hand).includes(c)) {
        const lead = g.trick.length ? g.trick[0].c[1] : null;
        throw new Error(!lead && g.tricks === 0 ? 'Lead the 2♣' : lead && p.hand.some(x => x[1] === lead) ? `Follow suit (${K.SUIT_NAME[lead]})` : !lead ? 'Hearts are not broken yet' : 'No points on the first trick');
      }
      p.hand.splice(p.hand.indexOf(c), 1);
      g.trick.push({ p: i, c });
      if (c[1] === 'H' && !g.broken) { g.broken = true; C.log(g, 'Hearts are broken.'); }
      if (g.trick.length < 4) g.turn = (i + 1) % 4;
      else {
        const w = K.trickWinner(g.trick, null), wp = g.players[w];
        wp.won.push(...g.trick.map(x => x.c));
        const tp = points(g.trick.map(x => x.c));
        g.lastTrick = { plays: g.trick.slice(), winner: w };
        C.log(g, `${wp.name} takes the trick${tp ? ` (${tp} point${tp === 1 ? '' : 's'})` : ''}.`);
        g.trick = []; g.tricks++; g.leader = g.turn = w;
        if (g.tricks === 13) endHand(g);
      }
    } else throw new Error('The game is not running');
    g.seq++;
  }

  function view(g, pid) {
    const over = g.phase === 'over', me = g.players.findIndex(p => p.id === pid);
    return {
      phase: g.phase, seq: g.seq, me: pid, options: g.options, log: g.log.slice(-60), results: g.results, winner: g.winner, resultText: g.resultText,
      actors: actors(g), turn: g.players[g.turn] ? g.players[g.turn].id : null, hand: g.hand, trick: g.trick, tricks: g.tricks, broken: g.broken,
      passDir: passDir(g), passed: Object.keys(g.passes), myPass: g.passes[pid] || null, received: g.received[pid] || null,
      lastTrick: g.lastTrick, lastHand: g.lastHand,
      players: g.players.map(p => Object.assign(C.pub(p), { count: p.hand.length, score: p.score, taken: points(p.won), tricksWon: p.won.length / 4, hand: p.id === pid || over ? p.hand : null })),
    };
  }
  return { OPTIONS, MIN_PLAYERS, MAX_PLAYERS, DIR_NAME, newGame, addPlayer, start, act, view, actors, rematch, legal, points, pts, passDir };
})();
if (typeof module !== 'undefined') module.exports = Engine;
