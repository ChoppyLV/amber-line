// Preferans, Sochi rules (3 players), 32 cards (7–A). Pure, host-authoritative engine on shared/core.js +
// shared/cards.js. view() hides hands (except open hands: a passer's cards in open whist, misère defenders),
// the talon until it is turned and the declarer's discard.
//
// Deal: 10 cards each, 2 in the talon. Bidding starts with the elder hand (left of the dealer). Bids, low→high:
// 6♠ 6♣ 6♦ 6♥ 6NT 7♠ … 8NT, misère, 9♠ … 10NT. Each bid must be higher; a pass is final. Misère may only be a
// player's first bid, and a misère bidder can only pass afterwards.
//  • A contract: the declarer takes the talon (shown to all), discards 2 face down and names a contract at least
//    as high as the winning bid. The other two, in turn, say whist or pass. Both pass → the contract counts as
//    made without play. One whists → open whist: the passer's cards are laid open and the whister plays them.
//  • Misère: the declarer takes the talon (not shown), discards 2 and must take no trick; defenders' cards are open.
//  • All pass → raspasy: everyone tries to take as few tricks as possible; the two talon cards are turned in the
//    first two tricks and set the suit to follow (nobody wins a trick that nobody could follow).
// Play: the elder hand leads. Follow suit; if you can't, you must trump; otherwise anything.
// Scoring (Sochi): game values 6:2, 7:4, 8:6, 9:8, 10:10, misère 10.
//  • Made → pulka (pool) + value. Failed → mountain + value × each missing trick, and every whister gets
//    value × missing tricks in whists on the declarer (consolation).
//  • Whists: each whister writes value × own tricks on the declarer (open whist: all defenders' tricks).
//    Defenders' duty: 6 → 4 tricks, 7 → 2, 8/9 → 1, 10 → none (no whist on 10). A whister who falls short of their
//    half (or of all of it alone) writes value × the shortfall into the mountain.
//  • Misère: made → pulka + 10; failed → mountain + 10 × tricks taken.
//  • Raspasy: mountain + 1 per trick; no trick at all → pulka + 1.
//  • A closed pulka (reached the pool size) takes no more: the excess first reduces your own mountain, the rest is
//    written as 5 whists per point on each opponent.
// The game ends when every pulka is closed. Settlement: mountains are compared with their average; each point of
// mountain above it costs 10 whists. Final score = whists written − whists against + mountain settlement.
const Engine = (function () {
  'use strict';
  const C = typeof Core !== 'undefined' ? Core : require('../../../shared/core.js');
  const K = typeof Cards !== 'undefined' ? Cards : require('../../../shared/cards.js');
  const MIN_PLAYERS = 3, MAX_PLAYERS = 3;
  const OPTIONS = [{ key: 'pool', label: 'Pulka (pool)', values: [[10, '10 each', 'The game ends when every pulka reaches 10'], [20, '20 each', 'A long game'], [6, '6 each', 'A short game']], def: 10 }];
  const SUITS = ['S', 'C', 'D', 'H', 'N'];
  const BIDS = [];
  for (const lv of [6, 7, 8]) for (const s of SUITS) BIDS.push(lv + s);
  BIDS.push('M');
  for (const lv of [9, 10]) for (const s of SUITS) BIDS.push(lv + s);
  const rank = b => BIDS.indexOf(b);
  const level = b => b === 'M' ? 0 : parseInt(b, 10);
  const trumpOf = b => b === 'M' ? null : b.slice(-1) === 'N' ? null : b.slice(-1);
  const VALUE = { 6: 2, 7: 4, 8: 6, 9: 8, 10: 10 }, DUTY = { 6: 4, 7: 2, 8: 1, 9: 1, 10: 0 };
  const bidName = b => b === 'M' ? 'misère' : b === 'pass' ? 'pass' : level(b) + (b.slice(-1) === 'N' ? ' NT' : K.SYM[b.slice(-1)]);

  const newGame = options => C.base(OPTIONS, options, {
    hand: 0, dealer: 0, phase2: null, talon: [], discard: [], bids: [null, null, null], passed: [false, false, false], high: -1, holder: -1,
    contract: null, declarer: -1, whist: [null, null, null], open: -1, trick: [], turn: 0, leader: 0, tricks: 0, taken: [0, 0, 0], mode: null,
    pulka: [0, 0, 0], gora: [0, 0, 0], whists: [[0, 0, 0], [0, 0, 0], [0, 0, 0]], lastTrick: null, lastHand: null, talonShown: false,
  });
  const addPlayer = (g, id, name, token, bot) => C.addPlayer(g, id, name, token, bot, MAX_PLAYERS, () => ({ hand: [] }));
  const rematch = g => C.rematch(g, newGame, addPlayer);
  const nx = i => (i + 1) % 3;

  function deal(g) {
    g.hand++;
    const deck = C.shuffle(g, K.deck(32));
    g.players.forEach((p, i) => p.hand = deck.slice(i * 10, i * 10 + 10));
    g.talon = deck.slice(30); g.discard = []; g.talonShown = false;
    g.bids = [null, null, null]; g.passed = [false, false, false]; g.high = -1; g.holder = -1;
    g.contract = null; g.declarer = -1; g.whist = [null, null, null]; g.open = -1; g.mode = null;
    g.trick = []; g.tricks = 0; g.taken = [0, 0, 0];
    g.phase = 'bid'; g.turn = nx(g.dealer);
    C.log(g, `Hand ${g.hand}: ${g.players[g.dealer].name} deals. ${g.players[g.turn].name} bids first.`);
  }
  function start(g, seed) {
    if (g.phase !== 'lobby') throw new Error('Already started');
    if (g.players.length !== 3) throw new Error('Preferans needs exactly 3 players');
    C.seedGame(g, seed);
    g.dealer = C.randInt(g, 3);
    deal(g);
  }
  // who controls the seat whose turn it is (open whist: the whister plays the passer's cards)
  const controller = (g, seat) => seat === g.open ? g.whist.findIndex(w => w === 'whist') : seat;
  function actors(g) {
    if (['bid', 'discard', 'whist'].includes(g.phase)) return [g.players[g.turn].id];
    if (g.phase === 'play') return [g.players[controller(g, g.turn)].id];
    return [];
  }

  // ---------------- legal cards ----------------
  // the suit that must be followed now (raspasy: the turned talon card in the first two tricks)
  function ledSuit(g) {
    if (g.trick.length) return g.trick[0].c[1];
    if (g.mode === 'raspasy' && g.tricks < 2) return g.talon[g.tricks][1];
    return null;
  }
  function legal(g, hand) {
    const lead = ledSuit(g); if (!lead) return hand.slice();
    const f = hand.filter(c => c[1] === lead); if (f.length) return f;
    const tr = g.contract ? trumpOf(g.contract) : null;
    if (tr) { const t = hand.filter(c => c[1] === tr); if (t.length) return t; }
    return hand.slice();
  }

  // ---------------- scoring ----------------
  function addPulka(g, i, x) {
    const room = Math.max(0, g.options.pool - g.pulka[i]), add = Math.min(x, room);
    g.pulka[i] += add; let over = x - add;
    if (over > 0) { const cut = Math.min(over, g.gora[i]); g.gora[i] -= cut; over -= cut; }
    if (over > 0) [0, 1, 2].forEach(j => { if (j !== i) g.whists[i][j] += 5 * over; });
  }
  // returns a summary of the hand for the UI/log; mutates pulka/gora/whists
  function scoreHand(g) {
    const d = g.declarer, t = g.taken, res = { mode: g.mode, contract: g.contract, declarer: d, taken: t.slice(), whist: g.whist.slice(), lines: [] };
    const name = i => g.players[i].name;
    if (g.mode === 'raspasy') {
      [0, 1, 2].forEach(i => { if (t[i] === 0) { addPulka(g, i, 1); res.lines.push(`${name(i)}: no tricks, pulka +1`); } else { g.gora[i] += t[i]; res.lines.push(`${name(i)}: mountain +${t[i]}`); } });
      return res;
    }
    if (g.mode === 'misere') {
      if (t[d] === 0) { addPulka(g, d, 10); res.lines.push(`${name(d)} makes the misère: pulka +10`); res.made = true; }
      else { g.gora[d] += 10 * t[d]; res.lines.push(`${name(d)} takes ${t[d]} trick${t[d] === 1 ? '' : 's'} on misère: mountain +${10 * t[d]}`); res.made = false; }
      return res;
    }
    const L = level(g.contract), v = VALUE[L], whisters = [0, 1, 2].filter(i => g.whist[i] === 'whist');
    const T = g.mode === 'passed' ? L : t[d], D = 10 - T;
    if (T >= L) { addPulka(g, d, v); res.lines.push(`${name(d)} makes ${bidName(g.contract)}${g.mode === 'passed' ? ' (both passed)' : ''}: pulka +${v}`); res.made = true; }
    else {
      const under = L - T; g.gora[d] += v * under; res.made = false;
      res.lines.push(`${name(d)} is ${under} short on ${bidName(g.contract)}: mountain +${v * under}`);
      whisters.forEach(i => { g.whists[i][d] += v * under; res.lines.push(`${name(i)}: consolation ${v * under} whists`); });
    }
    if (g.mode === 'passed') return res;
    if (whisters.length === 2) {
      whisters.forEach(i => { g.whists[i][d] += v * t[i]; if (t[i]) res.lines.push(`${name(i)}: ${v * t[i]} whists`); });
      if (D < DUTY[L]) { const half = Math.ceil(DUTY[L] / 2); whisters.forEach(i => { if (t[i] < half) { g.gora[i] += v * (half - t[i]); res.lines.push(`${name(i)} whisted and fell short: mountain +${v * (half - t[i])}`); } }); }
    } else if (whisters.length === 1) {
      const i = whisters[0];
      g.whists[i][d] += v * D; if (D) res.lines.push(`${name(i)}: ${v * D} whists (open whist)`);
      if (D < DUTY[L]) { g.gora[i] += v * (DUTY[L] - D); res.lines.push(`${name(i)} whisted and fell short: mountain +${v * (DUTY[L] - D)}`); }
    }
    return res;
  }
  // final settlement: whists balance + mountain against the average
  function settle(g) {
    const n = 3, mean = g.gora.reduce((a, b) => a + b, 0) / n;
    return [0, 1, 2].map(i => {
      let s = 0; for (let j = 0; j < n; j++) if (j !== i) s += g.whists[i][j] - g.whists[j][i];
      return Math.round((s + 10 * (mean - g.gora[i])) * 10) / 10;
    });
  }
  function endHand(g) {
    const res = scoreHand(g);
    g.lastHand = Object.assign(res, { hand: g.hand, talon: g.mode === 'misere' ? null : g.talon.slice(), discard: null });
    res.lines.forEach(l => C.log(g, l));
    if (g.pulka.every(p => p >= g.options.pool) || g.hand >= 400) return finish(g);
    g.dealer = nx(g.dealer);
    deal(g);
  }
  function finish(g) {
    g.phase = 'over';
    [0, 1, 2].forEach(i => { if (g.pulka[i] < g.options.pool) { g.gora[i] += g.options.pool - g.pulka[i]; g.pulka[i] = g.options.pool; } });   // only after the safety cap
    const final = settle(g);
    const rows = g.players.map((p, i) => ({ id: p.id, name: p.name, score: final[i], detail: `pulka ${g.pulka[i]} · mountain ${g.gora[i]} · whists ${g.whists[i].reduce((a, b) => a + b, 0)}` })).sort((a, b) => b.score - a.score);
    let place = 0; g.results = rows.map((r, k) => { if (k === 0 || r.score !== rows[k - 1].score) place = k + 1; return Object.assign(r, { place }); });
    const tied = rows[1].score === rows[0].score;
    g.winner = tied ? null : rows[0].id;
    g.resultText = tied ? 'The pulka is closed: a tie at the top!' : `The pulka is closed: ${rows[0].name} wins with ${rows[0].score > 0 ? '+' : ''}${rows[0].score}!`;
    C.log(g, g.resultText);
  }

  // ---------------- phases ----------------
  function endBidding(g) {
    const alive = [0, 1, 2].filter(i => !g.passed[i]);
    if (g.high < 0 && alive.length === 0) {         // all passed: raspasy
      g.mode = 'raspasy'; g.phase = 'play'; g.leader = g.turn = nx(g.dealer);
      C.log(g, 'Everyone passes: raspasy — take as few tricks as you can.');
      return true;
    }
    if (g.high >= 0 && alive.length <= 1 && alive[0] === g.holder) {
      g.declarer = g.holder; g.phase = 'discard'; g.turn = g.declarer;
      const d = g.players[g.declarer];
      if (BIDS[g.high] === 'M') { g.mode = 'misere'; C.log(g, `${d.name} plays misère and takes the talon.`); }
      else { g.talonShown = true; C.log(g, `${d.name} wins the bidding with ${bidName(BIDS[g.high])}. Talon: ${g.talon.map(K.label).join(' ')}.`); }
      d.hand.push(...g.talon);
      return true;
    }
    return false;
  }
  function nextBidder(g, i) { for (let k = 1; k <= 3; k++) { const j = (i + k) % 3; if (!g.passed[j]) return j; } return -1; }
  function startPlay(g) {
    g.phase = 'play'; g.leader = g.turn = nx(g.dealer); g.trick = []; g.tricks = 0;
    C.log(g, `${g.players[g.turn].name} leads.`);
  }

  function act(g, pid, a) {
    if (C.lobbyAct(g, pid, a, OPTIONS, MAX_PLAYERS, addPlayer)) return;
    const p = C.player(g, pid), i = g.players.indexOf(p);
    if (g.phase === 'bid') {
      if (i !== g.turn) throw new Error('Not your turn to bid');
      if (a.type === 'pass') { g.passed[i] = true; g.bids[i] = 'pass'; C.log(g, `${p.name} passes.`); }
      else if (a.type === 'bid') {
        const r = rank(a.bid);
        if (r < 0) throw new Error('Unknown bid');
        if (r <= g.high) throw new Error(`Bid higher than ${bidName(BIDS[g.high])}`);
        if (g.bids[i] === 'M') throw new Error('After misère you can only pass');
        if (a.bid === 'M' && g.bids[i] !== null) throw new Error('Misère can only be your first bid');
        g.high = r; g.holder = i; g.bids[i] = a.bid;
        C.log(g, `${p.name}: ${bidName(a.bid)}.`);
      } else throw new Error('Bid or pass');
      if (!endBidding(g)) g.turn = nextBidder(g, i);
    } else if (g.phase === 'discard') {
      if (i !== g.declarer || a.type !== 'discard') throw new Error('The declarer discards now');
      const cards = Array.isArray(a.cards) ? a.cards : [];
      if (cards.length !== 2 || new Set(cards).size !== 2 || !cards.every(c => p.hand.includes(c))) throw new Error('Choose 2 cards to discard');
      let contract;
      if (g.mode === 'misere') contract = 'M';
      else {
        contract = a.contract;
        if (rank(contract) < g.high || contract === 'M' || rank(contract) < 0) throw new Error(`Name a contract of at least ${bidName(BIDS[g.high])}`);
      }
      p.hand = p.hand.filter(c => !cards.includes(c)); g.discard = cards.slice(); g.contract = contract;
      if (g.mode === 'misere') { C.log(g, `${p.name} discards. Misère: the defenders' cards are open.`); startPlay(g); }
      else {
        g.mode = 'contract';
        C.log(g, `${p.name} discards and plays ${bidName(contract)}.`);
        if (level(contract) === 10) { g.mode = 'passed'; C.log(g, 'Ten: no whist.'); endHand(g); g.seq++; return; }
        g.phase = 'whist'; g.turn = nx(g.declarer);
      }
    } else if (g.phase === 'whist') {
      if (i !== g.turn) throw new Error('Not your turn');
      if (a.type !== 'whist' && a.type !== 'pass') throw new Error('Whist or pass');
      g.whist[i] = a.type; C.log(g, `${p.name}: ${a.type}.`);
      const other = nx(i);
      if (other !== g.declarer) g.turn = other;
      else {
        const ws = [0, 1, 2].filter(k => g.whist[k] === 'whist');
        if (!ws.length) { g.mode = 'passed'; C.log(g, 'Both pass: the contract counts as made.'); endHand(g); g.seq++; return; }
        if (ws.length === 1) { g.open = [0, 1, 2].find(k => k !== g.declarer && g.whist[k] === 'pass'); C.log(g, `Open whist: ${g.players[g.open].name}'s cards are laid open and ${g.players[ws[0]].name} plays them.`); }
        startPlay(g);
      }
    } else if (g.phase === 'play') {
      if (a.type !== 'play') throw new Error('Play a card');
      const seat = g.turn;
      if (controller(g, seat) !== i) throw new Error('Not your turn');
      const hand = g.players[seat].hand, c = a.card;
      if (!hand.includes(c)) throw new Error('Choose a card from the hand');
      if (!legal(g, hand).includes(c)) { const l = ledSuit(g), tr = g.contract && trumpOf(g.contract); throw new Error(hand.some(x => x[1] === l) ? `Follow suit (${K.SUIT_NAME[l]})` : `You must trump (${K.SUIT_NAME[tr]})`); }
      hand.splice(hand.indexOf(c), 1);
      g.trick.push({ p: seat, c });
      if (g.trick.length < 3) g.turn = nx(seat);
      else {
        let w;
        if (g.mode === 'raspasy' && g.tricks < 2) {
          const s = g.talon[g.tricks][1], f = g.trick.filter(x => x.c[1] === s);
          w = f.length ? K.trickWinner(f, null) : -1;
        } else w = K.trickWinner(g.trick, g.contract ? trumpOf(g.contract) : null);
        g.lastTrick = { plays: g.trick.slice(), winner: w, talon: g.mode === 'raspasy' && g.tricks < 2 ? g.talon[g.tricks] : null };
        if (w >= 0) { g.taken[w]++; g.leader = w; C.log(g, `${g.players[w].name} takes the trick.`); }
        else C.log(g, 'Nobody could follow the talon card: nobody takes the trick.');
        g.trick = []; g.tricks++; g.turn = g.leader;
        if (g.tricks === 10) endHand(g);
      }
    } else throw new Error('The game is not running');
    g.seq++;
  }

  function view(g, pid) {
    const over = g.phase === 'over', me = g.players.findIndex(p => p.id === pid);
    const openSeat = k => g.phase === 'play' && (k === g.open || (g.mode === 'misere' && k !== g.declarer));
    return {
      phase: g.phase, seq: g.seq, me: pid, options: g.options, log: g.log.slice(-60), results: g.results, winner: g.winner, resultText: g.resultText,
      actors: actors(g), turn: g.players[g.turn] ? g.players[g.turn].id : null, turnSeat: g.turn, hand: g.hand, dealer: g.dealer,
      bids: g.bids, high: g.high >= 0 ? BIDS[g.high] : null, holder: g.holder, passed: g.passed, contract: g.contract, declarer: g.declarer, mode: g.mode,
      whist: g.whist, open: g.open, trick: g.trick, tricks: g.tricks, taken: g.taken, lastTrick: g.lastTrick, lastHand: g.lastHand,
      talon: g.talonShown || over ? g.talon : (g.mode === 'raspasy' ? g.talon.slice(0, Math.min(2, g.tricks + 1)) : null),
      discard: me === g.declarer ? g.discard : null,
      pulka: g.pulka, gora: g.gora, whists: g.whists, settle: settle(g), bidsList: BIDS,
      players: g.players.map((p, k) => Object.assign(C.pub(p), { count: p.hand.length, hand: k === me || over || openSeat(k) ? p.hand : null, open: openSeat(k) })),
    };
  }
  return { OPTIONS, MIN_PLAYERS, MAX_PLAYERS, BIDS, VALUE, DUTY, newGame, addPlayer, start, act, view, actors, rematch, legal, ledSuit, rank, level, trumpOf, bidName, scoreHand, settle, addPulka, controller };
})();
if (typeof module !== 'undefined') module.exports = Engine;
