// Four in a Row (2 players): 7 columns × 6 rows, discs drop to the lowest free square of a column.
// Pure, host-authoritative engine on shared/core.js + shared/board.js. Nothing is hidden.
// Red moves first (colours drawn at random). Four of your discs in a line — across, down or diagonal — wins.
// A full board without four in a row is a draw.
const Engine = (function () {
  'use strict';
  const C = typeof Core !== 'undefined' ? Core : require('../../../shared/core.js');
  const Bd = typeof Board !== 'undefined' ? Board : require('../../../shared/board.js');
  const MIN_PLAYERS = 2, MAX_PLAYERS = 2, W = 7, H = 6;
  const OPTIONS = [];
  const opp = c => c === 'r' ? 'y' : 'r';
  const LINES = [[1, 0], [0, 1], [1, 1], [1, -1]];

  const newGame = options => C.base(OPTIONS, options, { cells: [], turn: 'r', red: 0, last: null, line: null });
  const addPlayer = (g, id, name, token, bot) => C.addPlayer(g, id, name, token, bot, MAX_PLAYERS);
  const rematch = g => C.rematch(g, newGame, addPlayer);

  // the square a disc dropped into column x lands on (row 0 = top), or -1 when the column is full
  function landing(cells, x) { for (let y = H - 1; y >= 0; y--) if (!cells[Bd.idx(x, y, W)]) return Bd.idx(x, y, W); return -1; }
  const columns = cells => [0, 1, 2, 3, 4, 5, 6].filter(x => landing(cells, x) >= 0);
  // the four-or-more line through i, or null
  function winLine(cells, i) {
    const v = cells[i]; if (!v) return null;
    for (const [dx, dy] of LINES) {
      if (Bd.lineLength(cells, i, dx, dy, W, H) < 4) continue;
      const line = [i];
      for (const s of [1, -1]) for (const j of Bd.ray(i, dx * s, dy * s, W, H)) { if (cells[j] !== v) break; line.push(j); }
      return line;
    }
    return null;
  }
  function drop(cells, x, c) { const i = landing(cells, x); if (i < 0) return null; const nc = cells.slice(); nc[i] = c; return { cells: nc, at: i }; }

  function start(g, seed) {
    if (g.phase !== 'lobby') throw new Error('Already started');
    if (g.players.length !== 2) throw new Error('Four in a Row needs 2 players');
    C.seedGame(g, seed);
    g.red = C.randInt(g, 2); g.cells = Array(W * H).fill(null); g.turn = 'r'; g.phase = 'play';
    C.log(g, `${g.players[g.red].name} plays red and starts.`);
  }
  const seatOf = (g, c) => c === 'r' ? g.red : 1 - g.red;
  const colourOf = (g, i) => i === g.red ? 'r' : 'y';
  const actors = g => g.phase === 'play' ? [g.players[seatOf(g, g.turn)].id] : [];
  function finish(g, wc, why) {
    g.phase = 'over';
    const discs = c => g.cells.filter(v => v === c).length;
    g.results = g.players.map((p, i) => ({ id: p.id, name: p.name, place: !wc ? 1 : colourOf(g, i) === wc ? 1 : 2, score: discs(colourOf(g, i)), detail: colourOf(g, i) === 'r' ? 'red' : 'yellow' })).sort((a, b) => a.place - b.place);
    g.winner = wc ? g.players[seatOf(g, wc)].id : null;
    g.resultText = why;
    C.log(g, why);
  }
  function act(g, pid, a) {
    if (C.lobbyAct(g, pid, a, OPTIONS, MAX_PLAYERS, addPlayer)) return;
    if (g.phase !== 'play') throw new Error('The game is not running');
    const p = C.player(g, pid), c = colourOf(g, g.players.indexOf(p));
    if (c !== g.turn) throw new Error('Not your turn');
    if (a.type === 'resign') { finish(g, opp(c), `${p.name} resigns.`); g.seq++; return; }
    if (a.type !== 'drop') throw new Error('Drop a disc into a column');
    const x = a.col | 0;
    if (x < 0 || x >= W) throw new Error('No such column');
    const r = drop(g.cells, x, c);
    if (!r) throw new Error('That column is full');
    g.cells = r.cells; g.last = { at: r.at, colour: c };
    const line = winLine(g.cells, r.at);
    if (line) { g.line = line; finish(g, c, `${p.name} connects four and wins!`); }
    else if (!columns(g.cells).length) finish(g, null, 'The board is full: a draw.');
    else g.turn = opp(c);
    g.seq++;
  }
  function view(g, pid) {
    const me = g.players.findIndex(p => p.id === pid);
    return {
      phase: g.phase, seq: g.seq, me: pid, options: g.options, log: g.log.slice(-60), results: g.results, winner: g.winner, resultText: g.resultText,
      actors: actors(g), cells: g.cells, turn: g.turn, last: g.last, line: g.line, open: g.phase === 'play' ? columns(g.cells) : [],
      myColour: me >= 0 ? colourOf(g, me) : null,
      players: g.players.map((p, i) => Object.assign(C.pub(p), { colour: colourOf(g, i) })),
    };
  }
  return { OPTIONS, MIN_PLAYERS, MAX_PLAYERS, W, H, newGame, addPlayer, start, act, view, actors, rematch, landing, columns, winLine, drop };
})();
if (typeof module !== 'undefined') module.exports = Engine;
