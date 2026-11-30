// Reversi (2 players), 8 × 8. Pure, host-authoritative engine on shared/core.js + shared/board.js. Nothing hidden.
//
// Start: two black and two white discs crossed in the centre; black moves first (colours drawn at random).
// Place a disc so that it closes one or more straight lines (across, down or diagonally) of the opponent's discs
// between it and another disc of yours; all of them flip to your colour. A move must flip at least one disc.
// If you have no legal move, you pass (automatically); when neither player can move, the game ends and the player
// with more discs wins.
const Engine = (function () {
  'use strict';
  const C = typeof Core !== 'undefined' ? Core : require('../../../shared/core.js');
  const Bd = typeof Board !== 'undefined' ? Board : require('../../../shared/board.js');
  const MIN_PLAYERS = 2, MAX_PLAYERS = 2, N = 8;
  const OPTIONS = [];
  const opp = c => c === 'b' ? 'w' : 'b';

  const newGame = options => C.base(OPTIONS, options, { cells: [], turn: 'b', black: 0, last: null, passed: null });
  const addPlayer = (g, id, name, token, bot) => C.addPlayer(g, id, name, token, bot, MAX_PLAYERS);
  const rematch = g => C.rematch(g, newGame, addPlayer);

  function setup() {
    const c = Array(N * N).fill(null);
    c[Bd.idx(3, 3, N)] = 'w'; c[Bd.idx(4, 4, N)] = 'w'; c[Bd.idx(4, 3, N)] = 'b'; c[Bd.idx(3, 4, N)] = 'b';
    return c;
  }
  // discs flipped by colour c playing at i (empty list = not a legal move)
  function flips(cells, i, c) {
    if (cells[i]) return [];
    const out = [];
    for (const [dx, dy] of Bd.DIRS8) {
      const line = [];
      for (const j of Bd.ray(i, dx, dy, N, N)) {
        if (cells[j] === opp(c)) { line.push(j); continue; }
        if (cells[j] === c && line.length) out.push(...line);
        break;
      }
    }
    return out;
  }
  const moves = (cells, c) => { const m = []; for (let i = 0; i < N * N; i++) if (flips(cells, i, c).length) m.push(i); return m; };
  function apply(cells, i, c) { const f = flips(cells, i, c), nc = cells.slice(); nc[i] = c; f.forEach(j => nc[j] = c); return nc; }
  const count = (cells, c) => cells.filter(v => v === c).length;

  function start(g, seed) {
    if (g.phase !== 'lobby') throw new Error('Already started');
    if (g.players.length !== 2) throw new Error('Reversi needs 2 players');
    C.seedGame(g, seed);
    g.black = C.randInt(g, 2); g.cells = setup(); g.turn = 'b'; g.phase = 'play';
    C.log(g, `${g.players[g.black].name} plays black and moves first.`);
  }
  const seatOf = (g, c) => c === 'b' ? g.black : 1 - g.black;
  const colourOf = (g, i) => i === g.black ? 'b' : 'w';
  const actors = g => g.phase === 'play' ? [g.players[seatOf(g, g.turn)].id] : [];
  function finish(g, why) {
    g.phase = 'over';
    const b = count(g.cells, 'b'), w = count(g.cells, 'w'), wc = b > w ? 'b' : w > b ? 'w' : null;
    g.results = g.players.map((p, i) => ({ id: p.id, name: p.name, place: !wc ? 1 : colourOf(g, i) === wc ? 1 : 2, score: count(g.cells, colourOf(g, i)), detail: colourOf(g, i) === 'b' ? 'black' : 'white' })).sort((a, z) => a.place - z.place);
    g.winner = wc ? g.players[seatOf(g, wc)].id : null;
    g.resultText = why || (wc ? `${g.players[seatOf(g, wc)].name} wins ${Math.max(b, w)}–${Math.min(b, w)}!` : `A draw, ${b}–${w}!`);
    C.log(g, g.resultText);
  }
  function act(g, pid, a) {
    if (C.lobbyAct(g, pid, a, OPTIONS, MAX_PLAYERS, addPlayer)) return;
    if (g.phase !== 'play') throw new Error('The game is not running');
    const p = C.player(g, pid), c = colourOf(g, g.players.indexOf(p));
    if (c !== g.turn) throw new Error('Not your turn');
    if (a.type === 'resign') { g.phase = 'over'; const w = seatOf(g, opp(c)); g.results = [w, 1 - w].map((i, k) => ({ id: g.players[i].id, name: g.players[i].name, place: k + 1, score: count(g.cells, colourOf(g, i)), detail: k ? 'resigned' : '' })); g.winner = g.players[w].id; g.resultText = `${p.name} resigns.`; C.log(g, g.resultText); g.seq++; return; }
    if (a.type !== 'play') throw new Error('Place a disc');
    const at = a.at | 0, f = flips(g.cells, at, c);
    if (!f.length) throw new Error(g.cells[at] ? 'That square is taken' : 'A move must flip at least one disc');
    g.cells = apply(g.cells, at, c);
    g.last = { at, flipped: f, colour: c }; g.passed = null;
    const sq = 'abcdefgh'[at % N] + (Math.floor(at / N) + 1);
    C.log(g, `${p.name}: ${sq}, flips ${f.length}.`);
    const o = opp(c);
    if (moves(g.cells, o).length) g.turn = o;
    else if (moves(g.cells, c).length) { g.passed = o; C.log(g, `${g.players[seatOf(g, o)].name} has no move and passes.`); }
    else finish(g);
    g.seq++;
  }
  function view(g, pid) {
    const me = g.players.findIndex(p => p.id === pid);
    return {
      phase: g.phase, seq: g.seq, me: pid, options: g.options, log: g.log.slice(-60), results: g.results, winner: g.winner, resultText: g.resultText,
      actors: actors(g), cells: g.cells, turn: g.turn, last: g.last, passed: g.passed, moves: g.phase === 'play' ? moves(g.cells, g.turn) : [],
      myColour: me >= 0 ? colourOf(g, me) : null,
      players: g.players.map((p, i) => Object.assign(C.pub(p), { colour: colourOf(g, i), discs: count(g.cells, colourOf(g, i)) })),
    };
  }
  return { OPTIONS, MIN_PLAYERS, MAX_PLAYERS, N, newGame, addPlayer, start, act, view, actors, rematch, setup, flips, moves, apply, count };
})();
if (typeof module !== 'undefined') module.exports = Engine;
