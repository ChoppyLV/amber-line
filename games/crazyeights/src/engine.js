// Crazy Eights (2–6 players), 52 cards. Pure, host-authoritative engine on shared/core.js + shared/cards.js.
// view() hides other players' hands and the stock.
//
// Deal 7 cards each with 2 players, 5 with more. The top card of the stock starts the discard pile (an 8 is
// put back and another card turned). In turn, play one card that matches the top card's rank or the current
// suit. Eights are wild: play one on anything and name the suit. If you cannot or will not play, draw one card;
// you may play it if it fits, otherwise pass. When the stock runs out the discard pile (except its top card) is
// shuffled into a new stock. The first player to empty their hand wins; everyone else scores penalty points for
// the cards they hold (8 = 50, K/Q/J/10 = 10, ace = 1, others their number). If nobody can play or draw for a
// whole lap, the hand ends and the fewest penalty points wins.
// House rules (lobby options): twos make the next player draw 2 (optionally stacking: answer a 2 with a 2 and
// the next player draws 4…), queens skip the next player, aces reverse the direction (with 2 players: skip).
const Engine = (function () {
  'use strict';
  const C = typeof Core !== 'undefined' ? Core : require('../../../shared/core.js');
  const K = typeof Cards !== 'undefined' ? Cards : require('../../../shared/cards.js');
  const MIN_PLAYERS = 2, MAX_PLAYERS = 6;
  const OPTIONS = [
    { key: 'twos', label: 'Twos', values: [['off', 'Plain', 'A 2 is an ordinary card'], ['draw2', 'Draw 2', 'The next player draws 2 and misses the turn'], ['stack', 'Draw 2, stacking', 'The next player draws 2 — or adds a 2 to pass on 4, 6…']], def: 'off' },
    { key: 'queens', label: 'Queens', values: [['off', 'Plain', 'A queen is an ordinary card'], ['skip', 'Skip', 'The next player misses the turn']], def: 'off' },
    { key: 'aces', label: 'Aces', values: [['off', 'Plain', 'An ace is an ordinary card'], ['reverse', 'Reverse', 'Play goes the other way (2 players: skip)']], def: 'off' },
  ];

  const newGame = options => C.base(OPTIONS, options, { stock: [], discard: [], suit: null, turn: 0, dir: 1, pending: 0, drew: null, passes: 0 });
  const addPlayer = (g, id, name, token, bot) => C.addPlayer(g, id, name, token, bot, MAX_PLAYERS, () => ({ hand: [] }));
  const rematch = g => C.rematch(g, newGame, addPlayer);

  const top = g => g.discard[g.discard.length - 1];
  const penalty = c => c[0] === '8' ? 50 : c[0] === 'A' ? 1 : 'TJQK'.includes(c[0]) ? 10 : +c[0];
  const handPoints = h => h.reduce((s, c) => s + penalty(c), 0);
  const nextIdx = (g, i, steps) => { const n = g.players.length; return ((i + g.dir * (steps || 1)) % n + n) % n; };
  // can card c be played now? (works on a view too: needs discard top, suit, pending, options)
  function canPlay(g, c) {
    if (g.pending) return g.options.twos === 'stack' && c[0] === '2';
    if (c[0] === '8') return true;
    const t = g.top || top(g);
    return c[0] === t[0] || c[1] === g.suit;
  }
  // refill the stock from the discard pile (top card stays); false if there is nothing to refill with
  function refill(g) {
    if (g.stock.length) return true;
    if (g.discard.length < 2) return false;
    const t = g.discard.pop();
    g.stock = C.shuffle(g, g.discard); g.discard = [t];
    C.log(g, 'The discard pile is shuffled into a new stock.');
    return true;
  }
  function drawCards(g, p, n) { let k = 0; while (k < n && refill(g)) { p.hand.push(g.stock.pop()); k++; } return k; }
  const canDraw = g => g.stock.length > 0 || g.discard.length > 1;

  function start(g, seed) {
    if (g.phase !== 'lobby') throw new Error('Already started');
    if (g.players.length < MIN_PLAYERS) throw new Error(`Need at least ${MIN_PLAYERS} players`);
    C.seedGame(g, seed);
    g.stock = C.shuffle(g, K.deck(52));
    const n = g.players.length === 2 ? 7 : 5;
    for (let r = 0; r < n; r++) g.players.forEach(p => p.hand.push(g.stock.pop()));
    // the starter: never an 8 (put it back in the middle of the stock and turn the next one)
    let c = g.stock.pop();
    while (c[0] === '8') { g.stock.splice(C.randInt(g, g.stock.length), 0, c); c = g.stock.pop(); }
    g.discard = [c]; g.suit = c[1];
    g.turn = C.randInt(g, g.players.length);
    g.phase = 'play';
    C.log(g, `Starter: ${K.label(c)}. ${g.players[g.turn].name} plays first.`);
  }
  const actors = g => g.phase === 'play' ? [g.players[g.turn].id] : [];
  function endTurn(g, steps) { g.turn = nextIdx(g, g.turn, steps); g.drew = null; }

  function finish(g, winner) {
    g.phase = 'over';
    const rows = g.players.map(p => ({ id: p.id, name: p.name, score: handPoints(p.hand), cards: p.hand.length }));
    rows.sort((a, b) => (a.id === winner ? -1 : b.id === winner ? 1 : 0) || a.score - b.score);
    // places: the player who went out is 1st; equal penalty points share a place
    let place = 0; g.results = rows.map((r, k) => { if (k === 0 || r.score !== rows[k - 1].score || rows[k - 1].id === winner) place = k + 1; return { id: r.id, name: r.name, score: r.score, place, detail: r.id === winner ? 'went out' : `${r.cards} card${r.cards === 1 ? '' : 's'} left` }; });
    g.winner = winner || (rows[1] && rows[1].score === rows[0].score ? null : rows[0].id);
    const w = g.players.find(p => p.id === g.winner);
    g.resultText = winner ? `${w.name} went out and wins!` : w ? `Nobody can play: ${w.name} wins with the fewest penalty points.` : 'Nobody can play: a tie on penalty points.';
    C.log(g, g.resultText);
  }

  function act(g, pid, a) {
    if (C.lobbyAct(g, pid, a, OPTIONS, MAX_PLAYERS, addPlayer)) return;
    if (g.phase !== 'play') throw new Error('The game is not running');
    const p = C.player(g, pid), i = g.players.indexOf(p);
    if (i !== g.turn) throw new Error('Not your turn');
    if (a.type === 'play') {
      const c = a.card;
      if (!p.hand.includes(c)) throw new Error('Choose a card from your hand');
      if (g.drew && c !== g.drew) throw new Error('After drawing you may only play the card you drew');
      if (!canPlay(g, c)) throw new Error(g.pending ? 'Answer the 2 with a 2, or draw' : `${K.label(c)} does not match ${K.label(top(g))}${g.suit !== top(g)[1] ? ' / ' + K.SUIT_NAME[g.suit] : ''}`);
      if (c[0] === '8' && !K.SUITS.includes(a.suit)) throw new Error('Name a suit for your 8');
      p.hand.splice(p.hand.indexOf(c), 1); g.discard.push(c); g.passes = 0;
      g.suit = c[0] === '8' ? a.suit : c[1];
      C.log(g, `${p.name} plays ${K.label(c)}${c[0] === '8' ? ` and names ${K.SUIT_NAME[a.suit]} ${K.SYM[a.suit]}` : ''}.`);
      if (!p.hand.length) { finish(g, pid); g.seq++; return; }
      let steps = 1;
      if (c[0] === '2' && g.options.twos !== 'off') { g.pending += 2; C.log(g, `${g.players[nextIdx(g, i)].name} must draw ${g.pending}${g.options.twos === 'stack' ? ' (or add a 2)' : ''}.`); }
      if (c[0] === 'Q' && g.options.queens === 'skip') { steps = 2; C.log(g, `${g.players[nextIdx(g, i)].name} is skipped.`); }
      if (c[0] === 'A' && g.options.aces === 'reverse') {
        if (g.players.length === 2) { steps = 2; C.log(g, `Reverse: ${g.players[nextIdx(g, i)].name} is skipped.`); }
        else { g.dir = -g.dir; C.log(g, 'Reverse: play changes direction.'); }
      }
      endTurn(g, steps);
    } else if (a.type === 'draw') {
      if (g.pending) {
        const n = drawCards(g, p, g.pending);
        C.log(g, `${p.name} draws ${n} and misses the turn.`);
        g.pending = 0; g.passes = 0; endTurn(g);
      } else {
        if (g.drew) throw new Error('You already drew this turn: play it or pass');
        if (!drawCards(g, p, 1)) throw new Error('Nothing left to draw: pass');
        g.drew = p.hand[p.hand.length - 1]; g.passes = 0;
        C.log(g, `${p.name} draws a card.`);
      }
    } else if (a.type === 'pass') {
      if (g.pending) throw new Error('Draw the penalty cards first');
      if (!g.drew && canDraw(g)) throw new Error('Draw a card first');
      C.log(g, `${p.name} passes.`);
      if (!g.drew) g.passes++;
      endTurn(g);
      if (g.passes >= g.players.length) finish(g, null);
    } else throw new Error('Unknown action');
    g.seq++;
  }

  function view(g, pid) {
    const over = g.phase === 'over';
    return {
      phase: g.phase, seq: g.seq, me: pid, options: g.options, log: g.log.slice(-60), results: g.results, winner: g.winner, resultText: g.resultText,
      actors: actors(g), turn: g.players[g.turn] ? g.players[g.turn].id : null, top: top(g) || null, discardCount: g.discard.length, stock: g.stock.length,
      suit: g.suit, dir: g.dir, pending: g.pending, drew: g.players[g.turn] && g.players[g.turn].id === pid ? g.drew : null, canDraw: canDraw(g),
      players: g.players.map(p => Object.assign(C.pub(p), { count: p.hand.length, hand: p.id === pid || over ? p.hand : null })),
    };
  }
  return { OPTIONS, MIN_PLAYERS, MAX_PLAYERS, newGame, addPlayer, start, act, view, actors, rematch, canPlay, penalty, handPoints };
})();
if (typeof module !== 'undefined') module.exports = Engine;
