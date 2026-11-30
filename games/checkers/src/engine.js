// Russian checkers (shashki), 2 players. Pure, host-authoritative engine on shared/core.js + shared/board.js.
// Nothing is hidden.
//
// 8 × 8 board, play on the dark squares; 12 men each, white moves first (who is white is drawn at random).
// Men move one square diagonally forward. Capturing is compulsory: jump an adjacent opponent piece onto the
// empty square behind it — men capture forwards AND backwards — and keep jumping while you can (you may pick
// any capturing sequence, not necessarily the longest). Captured pieces are removed after the move and can't be
// jumped twice. A man reaching the far row becomes a king at once, and if it can capture on as a king it carries
// on in the same move. Kings "fly": they move any distance diagonally, and capture a piece at any distance,
// landing on any empty square beyond it (if some landing square lets the capture continue, it must be one of those).
// You lose when you can't move (no pieces, or all blocked). Draw: 15 moves each with only kings moving and no
// capture, or 200 moves in all.
const Engine = (function () {
  'use strict';
  const C = typeof Core !== 'undefined' ? Core : require('../../../shared/core.js');
  const Bd = typeof Board !== 'undefined' ? Board : require('../../../shared/board.js');
  const MIN_PLAYERS = 2, MAX_PLAYERS = 2, N = 8;
  const OPTIONS = [];
  const dark = i => { const [x, y] = Bd.xy(i, N); return (x + y) % 2 === 1; };
  const side = v => v ? v.toLowerCase() : null;            // 'w' | 'b'
  const isKing = v => !!v && v === v.toUpperCase();
  const fwd = c => c === 'w' ? -1 : 1;                       // white moves up (towards row 0)
  const lastRow = c => c === 'w' ? 0 : N - 1;

  const newGame = options => C.base(OPTIONS, options, { cells: [], turn: 'w', white: 0, quiet: 0, plies: 0, last: null, moves: null, captured: { w: 0, b: 0 } });
  const addPlayer = (g, id, name, token, bot) => C.addPlayer(g, id, name, token, bot, MAX_PLAYERS);
  const rematch = g => C.rematch(g, newGame, addPlayer);

  function setup() {
    const cells = Array(N * N).fill(null);
    for (let i = 0; i < N * N; i++) if (dark(i)) { const y = Math.floor(i / N); if (y < 3) cells[i] = 'b'; else if (y > 4) cells[i] = 'w'; }
    return cells;
  }
  // every full legal move for colour c: [{ path: [i…], caps: [i…], promote }]
  function legalMoves(cells, c) {
    const caps = [];
    for (let i = 0; i < N * N; i++) if (side(cells[i]) === c) captureFrom(cells, i, i, isKing(cells[i]), c, [i], [], caps);
    if (caps.length) return caps;
    const out = [];
    for (let i = 0; i < N * N; i++) {
      if (side(cells[i]) !== c) continue;
      for (const [dx, dy] of Bd.DIAG) {
        if (isKing(cells[i])) { for (const j of Bd.ray(i, dx, dy, N, N)) { if (cells[j]) break; out.push({ path: [i, j], caps: [], promote: false }); } }
        else if (dy === fwd(c)) { const r = Bd.ray(i, dx, dy, N, N); if (r.length && !cells[r[0]]) out.push({ path: [i, r[0]], caps: [], promote: Math.floor(r[0] / N) === lastRow(c) }); }
      }
    }
    return out;
  }
  // depth-first search of capture sequences from `at` (the moving piece started on `from`, which counts as empty)
  function captureFrom(cells, from, at, king, c, path, taken, out) {
    let found = false;
    const empty = j => j === from || !cells[j];
    for (const [dx, dy] of Bd.DIAG) {
      const r = Bd.ray(at, dx, dy, N, N);
      let k = 0;
      if (king) while (k < r.length && empty(r[k])) k++;       // fly over empty squares
      if (k >= r.length) continue;
      const v = r[k];
      if (!cells[v] || v === from || side(cells[v]) === c || taken.includes(v)) continue;   // own piece, or one already jumped
      const lands = [];
      for (let m = k + 1; m < r.length && empty(r[m]); m++) { lands.push(r[m]); if (!king) break; }
      if (!lands.length) continue;
      // a landing square from which the capture continues must be chosen if there is one
      const cont = [], stop = [];
      for (const L of lands) {
        const nowKing = king || Math.floor(L / N) === lastRow(c);
        const sub = []; captureFrom(cells, from, L, nowKing, c, path.concat([L]), taken.concat([v]), sub);
        if (sub.length) cont.push(sub); else stop.push(L);
      }
      found = true;
      if (cont.length) cont.forEach(s => out.push(...s));
      else stop.forEach(L => out.push({ path: path.concat([L]), caps: taken.concat([v]), promote: king ? false : Math.floor(L / N) === lastRow(c) || path.some(p => p !== from && Math.floor(p / N) === lastRow(c)) }));
    }
    return found;
  }
  function apply(cells, m) {
    const c = side(cells[m.path[0]]), king = isKing(cells[m.path[0]]);
    const promoted = king || m.promote || m.path.slice(1).some(p => Math.floor(p / N) === lastRow(c));
    cells[m.path[0]] = null;
    m.caps.forEach(i => cells[i] = null);
    cells[m.path[m.path.length - 1]] = promoted ? c.toUpperCase() : c;
  }

  function start(g, seed) {
    if (g.phase !== 'lobby') throw new Error('Already started');
    if (g.players.length !== 2) throw new Error('Checkers needs 2 players');
    C.seedGame(g, seed);
    g.white = C.randInt(g, 2); g.cells = setup(); g.turn = 'w'; g.phase = 'play';
    g.moves = legalMoves(g.cells, 'w');
    C.log(g, `${g.players[g.white].name} plays white and moves first.`);
  }
  const colourOf = (g, i) => i === g.white ? 'w' : 'b';
  const seatOf = (g, c) => c === 'w' ? g.white : 1 - g.white;
  const actors = g => g.phase === 'play' ? [g.players[seatOf(g, g.turn)].id] : [];

  function finish(g, winnerColour, why) {
    g.phase = 'over'; g.moves = null;
    const w = winnerColour ? seatOf(g, winnerColour) : -1;
    g.results = g.players.map((p, i) => ({ id: p.id, name: p.name, place: w < 0 ? 1 : i === w ? 1 : 2, score: g.cells.filter(v => side(v) === colourOf(g, i)).length, detail: colourOf(g, i) === 'w' ? 'white' : 'black' }))
      .sort((a, b) => a.place - b.place);
    g.winner = w < 0 ? null : g.players[w].id;
    g.resultText = w < 0 ? `A draw (${why}).` : `${g.players[w].name} wins — ${why}.`;
    C.log(g, g.resultText);
  }
  const sameMove = (a, b) => a.length === b.length && a.every((x, k) => x === b[k]);
  function act(g, pid, a) {
    if (C.lobbyAct(g, pid, a, OPTIONS, MAX_PLAYERS, addPlayer)) return;
    if (g.phase !== 'play') throw new Error('The game is not running');
    const p = C.player(g, pid), i = g.players.indexOf(p);
    if (colourOf(g, i) !== g.turn) throw new Error('Not your turn');
    if (a.type === 'resign') { finish(g, g.turn === 'w' ? 'b' : 'w', `${p.name} resigned`); g.seq++; return; }
    if (a.type !== 'move' || !Array.isArray(a.path)) throw new Error('Make a move');
    const m = g.moves.find(x => sameMove(x.path, a.path));
    if (!m) throw new Error(g.moves.some(x => x.caps.length) ? 'You must capture' : 'Not a legal move');
    const king = isKing(g.cells[m.path[0]]);
    apply(g.cells, m);
    g.captured[g.turn] += m.caps.length;
    g.last = { path: m.path, caps: m.caps };
    g.plies++;
    g.quiet = m.caps.length || !king ? 0 : g.quiet + 1;
    const opp = g.turn === 'w' ? 'b' : 'w';
    C.log(g, `${p.name}: ${m.path.map(sq).join(m.caps.length ? ':' : '-')}${m.caps.length ? ` (takes ${m.caps.length})` : ''}.`);
    g.turn = opp;
    g.moves = legalMoves(g.cells, opp);
    if (!g.moves.length) finish(g, g.turn === 'w' ? 'b' : 'w', g.cells.some(v => side(v) === opp) ? 'the opponent is blocked' : 'no pieces left');
    else if (g.quiet >= 30) finish(g, null, '15 king moves each without a capture');
    else if (g.plies >= 400) finish(g, null, 'move limit');
    g.seq++;
  }
  // square names a1…h8 (a1 = bottom-left from white's side)
  const sq = i => { const [x, y] = Bd.xy(i, N); return 'abcdefgh'[x] + (N - y); };

  function view(g, pid) {
    const me = g.players.findIndex(p => p.id === pid);
    return {
      phase: g.phase, seq: g.seq, me: pid, options: g.options, log: g.log.slice(-60), results: g.results, winner: g.winner, resultText: g.resultText,
      actors: actors(g), cells: g.cells, turn: g.turn, myColour: me >= 0 ? colourOf(g, me) : null, white: g.players[g.white] ? g.players[g.white].id : null,
      moves: g.phase === 'play' ? g.moves : null, last: g.last, quiet: g.quiet, captured: g.captured,
      players: g.players.map((p, i) => Object.assign(C.pub(p), { colour: colourOf(g, i), pieces: g.cells.filter(v => side(v) === colourOf(g, i)).length })),
    };
  }
  return { OPTIONS, MIN_PLAYERS, MAX_PLAYERS, N, newGame, addPlayer, start, act, view, actors, rematch, legalMoves, apply, setup, sq, side, isKing, dark };
})();
if (typeof module !== 'undefined') module.exports = Engine;
