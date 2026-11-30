// Liar's Dice (2–6 players). Pure, host-authoritative engine on shared/core.js. view() hides other players' dice.
//
// Everyone has 5 dice under a cup. Each round all roll in secret, then players take turns bidding on how many
// dice on the whole table show a face ("four 5s"). Each bid must be higher than the last: more dice, or the
// same number of dice with a higher face. Instead of bidding you may call "liar" on the last bid: all dice are
// shown. If the table has at least that many, the caller loses a die; otherwise the bidder does. The loser
// opens the next round (if out, the next player does). Lose your last die and you are out; the last player
// with dice wins.
// Lobby option onesWild: ones count as every face. Bids on ones are then allowed (not as the opening bid):
// changing to ones needs at least half the quantity (rounded up), changing back from ones needs double + 1.
const Engine = (function () {
  'use strict';
  const C = typeof Core !== 'undefined' ? Core : require('../../../shared/core.js');
  const MIN_PLAYERS = 2, MAX_PLAYERS = 6, DICE = 5;
  const OPTIONS = [{ key: 'onesWild', label: 'Ones', values: [['off', 'Plain', 'Ones are just ones'], ['on', 'Wild', 'Ones count as every face (Perudo style bidding on ones)']], def: 'off' }];

  const newGame = options => C.base(OPTIONS, options, { turn: 0, bid: null, round: 0, out: [], last: null });
  const addPlayer = (g, id, name, token, bot) => C.addPlayer(g, id, name, token, bot, MAX_PLAYERS, () => ({ dice: [] }));
  const rematch = g => C.rematch(g, newGame, addPlayer);

  const wild = g => g.options.onesWild === 'on';
  const active = (g, i) => g.players[i].dice.length > 0;
  function nextActive(g, i) { const n = g.players.length; for (let k = 1; k <= n; k++) { const j = (i + k) % n; if (active(g, j)) return j; } return i; }
  const totalDice = g => g.players.reduce((s, p) => s + (p.count !== undefined ? p.count : p.dice.length), 0);   // works on views too
  // how many dice match a face (ones count too when wild, unless the face is 1)
  const count = (g, face) => g.players.reduce((s, p) => s + p.dice.filter(d => d === face || (wild(g) && face !== 1 && d === 1)).length, 0);
  const faceName = (q, f) => `${q} × ${f}${q === 1 ? '' : 's'}`;

  // is bid b = {q, f} a legal raise over prev (null = opening)? Returns an error text or null.
  function bidError(g, b, prev) {
    const total = totalDice(g);
    if (!Number.isInteger(b.q) || !Number.isInteger(b.f) || b.f < 1 || b.f > 6) return 'Choose a face from 1 to 6';
    if (b.q < 1 || b.q > total) return `Bid between 1 and ${total} dice`;
    if (!prev) return wild(g) && b.f === 1 ? 'With wild ones you cannot open on ones' : null;
    if (!wild(g) || (b.f !== 1 && prev.f !== 1)) return b.q > prev.q || (b.q === prev.q && b.f > prev.f) ? null : 'Raise the number of dice, or keep it and raise the face';
    if (b.f === 1 && prev.f === 1) return b.q > prev.q ? null : 'Bid more ones';
    if (b.f === 1) { const need = Math.ceil(prev.q / 2); return b.q >= need ? null : `Changing to ones needs at least ${need}`; }
    const need = prev.q * 2 + 1; return b.q >= need ? null : `Changing from ones needs at least ${need}`;
  }
  // the smallest legal bid on a face (null if none fits)
  function minBid(g, f, prev) {
    for (let q = 1; q <= totalDice(g); q++) if (!bidError(g, { q, f }, prev)) return { q, f };
    return null;
  }

  function roll(g) {
    g.round++;
    g.players.forEach(p => { p.dice = p.dice.map(() => 1 + C.randInt(g, 6)).sort((a, b) => a - b); });
    g.bid = null;
  }
  function start(g, seed) {
    if (g.phase !== 'lobby') throw new Error('Already started');
    if (g.players.length < MIN_PLAYERS) throw new Error(`Need at least ${MIN_PLAYERS} players`);
    C.seedGame(g, seed);
    g.players.forEach(p => p.dice = Array(DICE).fill(1));
    g.turn = C.randInt(g, g.players.length);
    roll(g); g.phase = 'play';
    C.log(g, `Everyone rolls ${DICE} dice. ${g.players[g.turn].name} opens the bidding.`);
  }
  const actors = g => g.phase === 'play' ? [g.players[g.turn].id] : [];

  function finish(g) {
    g.phase = 'over';
    const win = g.players.find((p, i) => active(g, i));
    g.out.push(win.id);
    const n = g.out.length;
    g.results = g.out.slice().reverse().map((id, k) => { const p = g.players.find(q => q.id === id); return { id, name: p.name, place: k + 1, score: k === 0 ? p.dice.length : 0, detail: k === 0 ? `won with ${p.dice.length} dice left` : `out ${ordinal(n - k)}` }; });
    g.winner = win.id;
    g.resultText = `${win.name} wins Liar's Dice!`;
    C.log(g, g.resultText);
  }
  const ordinal = k => k + (k === 1 ? 'st' : k === 2 ? 'nd' : k === 3 ? 'rd' : 'th');

  function act(g, pid, a) {
    if (C.lobbyAct(g, pid, a, OPTIONS, MAX_PLAYERS, addPlayer)) return;
    if (g.phase !== 'play') throw new Error('The game is not running');
    const p = C.player(g, pid), i = g.players.indexOf(p);
    if (i !== g.turn) throw new Error('Not your turn');
    if (a.type === 'bid') {
      const b = { q: a.q | 0, f: a.f | 0 }, err = bidError(g, b, g.bid && g.bid);
      if (err) throw new Error(err);
      g.bid = { q: b.q, f: b.f, by: pid };
      C.log(g, `${p.name} bids ${faceName(b.q, b.f)}.`);
      g.turn = nextActive(g, i);
    } else if (a.type === 'liar') {
      if (!g.bid) throw new Error('Nothing to call yet: make the opening bid');
      const bidder = C.player(g, g.bid.by), n = count(g, g.bid.f), ok = n >= g.bid.q;
      const loser = ok ? p : bidder, li = g.players.indexOf(loser);
      g.last = { round: g.round, bid: g.bid, caller: pid, count: n, loser: loser.id, wild: wild(g), dice: g.players.map(q => ({ id: q.id, dice: q.dice.slice() })) };
      C.log(g, `${p.name} calls liar on ${bidder.name}'s ${faceName(g.bid.q, g.bid.f)}: there ${n === 1 ? 'is' : 'are'} ${n}. ${loser.name} loses a die.`);
      loser.dice.pop();
      if (!loser.dice.length) { g.out.push(loser.id); C.log(g, `${loser.name} is out.`); }
      if (g.players.filter((q, k) => active(g, k)).length === 1) { g.bid = null; finish(g); }
      else { g.turn = active(g, li) ? li : nextActive(g, li); roll(g); C.log(g, `New round: ${g.players[g.turn].name} opens.`); }
    } else throw new Error('Unknown action');
    g.seq++;
  }

  function view(g, pid) {
    const over = g.phase === 'over';
    return {
      phase: g.phase, seq: g.seq, me: pid, options: g.options, log: g.log.slice(-60), results: g.results, winner: g.winner, resultText: g.resultText,
      actors: actors(g), turn: g.players[g.turn] ? g.players[g.turn].id : null, bid: g.bid, round: g.round, out: g.out, last: g.last, total: totalDice(g),
      players: g.players.map(p => Object.assign(C.pub(p), { count: p.dice.length, dice: p.id === pid || over ? p.dice : null })),
    };
  }
  return { OPTIONS, MIN_PLAYERS, MAX_PLAYERS, DICE, newGame, addPlayer, start, act, view, actors, rematch, bidError, minBid, count, totalDice, faceName };
})();
if (typeof module !== 'undefined') module.exports = Engine;
