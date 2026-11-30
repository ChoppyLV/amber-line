// Spades (4 players in two partnerships: seats 1+3 vs 2+4). Pure, host-authoritative engine on shared/core.js
// + shared/cards.js. view() hides other players' hands.
//
// Each hand: 13 cards each. Starting left of the dealer, everyone bids once how many tricks they will take
// (0 = Nil). Partners' bids add up to the team's contract. The player left of the dealer leads the first trick.
// Follow suit if you can; otherwise play anything. Spades are always trumps. Spades may not be led until one has
// been played on another suit ("broken"), unless you hold only spades.
// Scoring per team: contract made → 10 × contract + 1 per extra trick ("bag"); missed → −10 × contract.
// Every 10 bags collected → −100. Nil: +100 if that player takes no trick, −100 if they take any (their tricks
// don't count for the partner's bid, but do count as bags). First team to the target (500, or 300) wins
// (the higher score if both pass it; play on if tied); a team at −200 or below loses.
const Engine = (function () {
  'use strict';
  const C = typeof Core !== 'undefined' ? Core : require('../../../shared/core.js');
  const K = typeof Cards !== 'undefined' ? Cards : require('../../../shared/cards.js');
  const MIN_PLAYERS = 4, MAX_PLAYERS = 4;
  const OPTIONS = [{ key: 'target', label: 'Game to', values: [[500, '500 points', 'The usual game'], [300, '300 points', 'A shorter game']], def: 500 }];
  const team = i => i % 2;            // seats 0+2 = team 0, 1+3 = team 1

  const newGame = options => C.base(OPTIONS, options, { hand: 0, dealer: 0, bids: [null, null, null, null], trick: [], turn: 0, tricks: 0, broken: false, taken: [0, 0, 0, 0], score: [0, 0], bags: [0, 0], lastTrick: null, lastHand: null });
  const addPlayer = (g, id, name, token, bot) => C.addPlayer(g, id, name, token, bot, MAX_PLAYERS, () => ({ hand: [] }));
  const rematch = g => C.rematch(g, newGame, addPlayer);

  // cards that may be played now (works on a view too: needs trick and broken)
  function legal(g, hand) {
    if (g.trick.length) return K.follow(hand, g.trick[0].c[1]);
    if (!g.broken) { const ns = hand.filter(c => c[1] !== 'S'); if (ns.length) return ns; }
    return hand.slice();
  }

  function deal(g) {
    g.hand++;
    const deck = C.shuffle(g, K.deck(52));
    g.players.forEach((p, i) => p.hand = deck.slice(i * 13, i * 13 + 13));
    g.bids = [null, null, null, null]; g.trick = []; g.tricks = 0; g.broken = false; g.taken = [0, 0, 0, 0];
    g.phase = 'bid'; g.turn = (g.dealer + 1) % 4;
    C.log(g, `Hand ${g.hand}: ${g.players[g.dealer].name} deals. ${g.players[g.turn].name} bids first.`);
  }
  function start(g, seed) {
    if (g.phase !== 'lobby') throw new Error('Already started');
    if (g.players.length !== 4) throw new Error('Spades needs exactly 4 players');
    C.seedGame(g, seed);
    g.dealer = C.randInt(g, 4);
    deal(g);
  }
  const actors = g => (g.phase === 'bid' || g.phase === 'play') ? [g.players[g.turn].id] : [];

  // score one team's hand: returns { pts, bags, made, nil: [{seat, ok}] }
  function scoreTeam(bids, taken, t) {
    const seats = [t, t + 2];
    let pts = 0, bags = 0; const nil = [];
    const contract = seats.reduce((s, i) => s + (bids[i] > 0 ? bids[i] : 0), 0);
    const counted = seats.reduce((s, i) => s + (bids[i] > 0 ? taken[i] : 0), 0);
    seats.forEach(i => { if (bids[i] === 0) { const ok = taken[i] === 0; nil.push({ seat: i, ok }); pts += ok ? 100 : -100; bags += taken[i]; } });
    let made = true;
    if (contract > 0) {
      if (counted >= contract) { pts += 10 * contract + (counted - contract); bags += counted - contract; }
      else { pts -= 10 * contract; made = false; }
    }
    // bags from a nil player's tricks still score 1 each
    pts += seats.reduce((s, i) => s + (bids[i] === 0 ? taken[i] : 0), 0);
    return { pts, bags, made, contract, counted, nil };
  }
  function endHand(g) {
    const res = [0, 1].map(t => scoreTeam(g.bids, g.taken, t));
    res.forEach((r, t) => {
      g.score[t] += r.pts; g.bags[t] += r.bags;
      while (g.bags[t] >= 10) { g.bags[t] -= 10; g.score[t] -= 100; r.bagPenalty = (r.bagPenalty || 0) + 100; }
    });
    g.lastHand = { hand: g.hand, bids: g.bids.slice(), taken: g.taken.slice(), res };
    C.log(g, `Hand ${g.hand}: ${res.map((r, t) => `${teamName(g, t)} ${r.pts >= 0 ? '+' : ''}${r.pts - (r.bagPenalty || 0)}`).join(', ')}.`);
    const [a, b] = g.score, T = g.options.target;
    if (a <= -200 || b <= -200 || ((a >= T || b >= T) && a !== b)) return finish(g);
    g.dealer = (g.dealer + 1) % 4;
    deal(g);
  }
  const teamName = (g, t) => `${g.players[t].name} & ${g.players[t + 2].name}`;
  function finish(g) {
    g.phase = 'over';
    const [a, b] = g.score;
    const w = a <= -200 && b > -200 ? 1 : b <= -200 && a > -200 ? 0 : a > b ? 0 : b > a ? 1 : null;
    g.results = g.players.map((p, i) => ({ id: p.id, name: p.name, score: g.score[team(i)], place: w === null ? 1 : team(i) === w ? 1 : 3, detail: teamName(g, team(i)) }))
      .sort((x, y) => x.place - y.place || y.score - x.score);
    g.winner = w === null ? null : g.players[w].id;
    g.resultText = w === null ? 'A tie!' : `${teamName(g, w)} win, ${g.score[w]} to ${g.score[1 - w]}!`;
    C.log(g, g.resultText);
  }

  function act(g, pid, a) {
    if (C.lobbyAct(g, pid, a, OPTIONS, MAX_PLAYERS, addPlayer)) return;
    const p = C.player(g, pid), i = g.players.indexOf(p);
    if (g.phase !== 'bid' && g.phase !== 'play') throw new Error('The game is not running');
    if (i !== g.turn) throw new Error('Not your turn');
    if (g.phase === 'bid') {
      if (a.type !== 'bid') throw new Error('Make your bid');
      const n = a.n | 0;
      if (!(n >= 0 && n <= 13) || a.n === undefined) throw new Error('Bid 0 (Nil) to 13 tricks');
      g.bids[i] = n;
      C.log(g, `${p.name} bids ${n === 0 ? 'Nil' : n}.`);
      g.turn = (i + 1) % 4;
      if (g.bids.every(b => b !== null)) { g.phase = 'play'; g.turn = (g.dealer + 1) % 4; C.log(g, `${g.players[g.turn].name} leads.`); }
    } else {
      if (a.type !== 'play') throw new Error('Play a card');
      const c = a.card;
      if (!p.hand.includes(c)) throw new Error('Choose a card from your hand');
      if (!legal(g, p.hand).includes(c)) throw new Error(g.trick.length ? `Follow suit (${K.SUIT_NAME[g.trick[0].c[1]]})` : 'Spades are not broken yet');
      p.hand.splice(p.hand.indexOf(c), 1);
      g.trick.push({ p: i, c });
      if (c[1] === 'S' && !g.broken) { g.broken = true; C.log(g, 'Spades are broken.'); }
      if (g.trick.length < 4) g.turn = (i + 1) % 4;
      else {
        const w = K.trickWinner(g.trick, 'S');
        g.taken[w]++; g.lastTrick = { plays: g.trick.slice(), winner: w };
        C.log(g, `${g.players[w].name} takes the trick.`);
        g.trick = []; g.tricks++; g.turn = w;
        if (g.tricks === 13) endHand(g);
      }
    }
    g.seq++;
  }

  function view(g, pid) {
    const over = g.phase === 'over';
    return {
      phase: g.phase, seq: g.seq, me: pid, options: g.options, log: g.log.slice(-60), results: g.results, winner: g.winner, resultText: g.resultText,
      actors: actors(g), turn: g.players[g.turn] ? g.players[g.turn].id : null, hand: g.hand, dealer: g.players[g.dealer] ? g.players[g.dealer].id : null,
      bids: g.bids, trick: g.trick, tricks: g.tricks, broken: g.broken, taken: g.taken, score: g.score, bags: g.bags, lastTrick: g.lastTrick, lastHand: g.lastHand,
      players: g.players.map(p => Object.assign(C.pub(p), { count: p.hand.length, hand: p.id === pid || over ? p.hand : null })),
    };
  }
  return { OPTIONS, MIN_PLAYERS, MAX_PLAYERS, newGame, addPlayer, start, act, view, actors, rematch, legal, scoreTeam, team };
})();
if (typeof module !== 'undefined') module.exports = Engine;
