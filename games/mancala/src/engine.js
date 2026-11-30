// Mancala, Kalah rules (2 players). Pure, host-authoritative engine on shared/core.js. Nothing is hidden.
//
// Each player has 6 pits (4 seeds each by default) and a store on their right. Pick up all seeds from one of your
// pits and sow them one by one counter-clockwise into the following pits and your own store (never into the
// opponent's store). Last seed in your store → you move again. Last seed in one of your own empty pits while the
// opposite pit has seeds → capture: both go into your store. When one player's pits are all empty, the other
// player puts all the seeds left on their side into their store. Most seeds in the store wins.
// Layout: pits 0–5 = first seat's side, 6 = its store, 7–12 = second seat's side, 13 = its store.
const Engine = (function () {
  'use strict';
  const C = typeof Core !== 'undefined' ? Core : require('../../../shared/core.js');
  const MIN_PLAYERS = 2, MAX_PLAYERS = 2;
  const OPTIONS = [{ key: 'seeds', label: 'Seeds per pit', values: [[4, '4', 'The usual game (48 seeds)'], [3, '3', 'A shorter game'], [6, '6', 'A longer game']], def: 4 }];
  const STORE = [6, 13];
  const side = p => p < 7 ? 0 : 1;                 // whose side pit p is on (stores included)
  const pitsOf = s => s === 0 ? [0, 1, 2, 3, 4, 5] : [7, 8, 9, 10, 11, 12];
  const opposite = p => 12 - p;

  const newGame = options => C.base(OPTIONS, options, { board: [], turn: 0, last: null, plies: 0 });
  const addPlayer = (g, id, name, token, bot) => C.addPlayer(g, id, name, token, bot, MAX_PLAYERS);
  const rematch = g => C.rematch(g, newGame, addPlayer);

  // sow from pit p for side s on a board copy: { board, again, capture, lastPit, ended }
  function sow(board, s, p) {
    const b = board.slice();
    let n = b[p], i = p; b[p] = 0;
    while (n > 0) { i = (i + 1) % 14; if (i === STORE[1 - s]) continue; b[i]++; n--; }
    let capture = 0;
    if (i !== STORE[s] && side(i) === s && b[i] === 1 && b[opposite(i)] > 0) {
      capture = b[opposite(i)] + 1; b[STORE[s]] += capture; b[i] = 0; b[opposite(i)] = 0;
    }
    let ended = false;   // one side empty → the other side sweeps its seeds into its own store
    for (const t of [0, 1]) if (pitsOf(t).every(q => !b[q])) {
      ended = true; const o = 1 - t;
      pitsOf(o).forEach(q => { b[STORE[o]] += b[q]; b[q] = 0; });
    }
    return { board: b, again: i === STORE[s] && !ended, capture, lastPit: i, ended };
  }
  const moves = (board, s) => pitsOf(s).filter(p => board[p] > 0);

  function start(g, seed) {
    if (g.phase !== 'lobby') throw new Error('Already started');
    if (g.players.length !== 2) throw new Error('Mancala needs 2 players');
    C.seedGame(g, seed);
    g.board = Array(14).fill(g.options.seeds); g.board[6] = 0; g.board[13] = 0;
    g.turn = C.randInt(g, 2); g.phase = 'play';
    C.log(g, `${g.players[g.turn].name} moves first.`);
  }
  const actors = g => g.phase === 'play' ? [g.players[g.turn].id] : [];
  function finish(g) {
    g.phase = 'over';
    const s = [g.board[6], g.board[13]], w = s[0] > s[1] ? 0 : s[1] > s[0] ? 1 : -1;
    g.results = g.players.map((p, i) => ({ id: p.id, name: p.name, place: w < 0 ? 1 : i === w ? 1 : 2, score: s[i] })).sort((a, b) => a.place - b.place);
    g.winner = w < 0 ? null : g.players[w].id;
    g.resultText = w < 0 ? `A draw, ${s[0]} each!` : `${g.players[w].name} wins ${s[w]} to ${s[1 - w]}!`;
    C.log(g, g.resultText);
  }
  function act(g, pid, a) {
    if (C.lobbyAct(g, pid, a, OPTIONS, MAX_PLAYERS, addPlayer)) return;
    if (g.phase !== 'play') throw new Error('The game is not running');
    const p = C.player(g, pid), s = g.players.indexOf(p);
    if (s !== g.turn) throw new Error('Not your turn');
    if (a.type !== 'sow') throw new Error('Choose a pit');
    const pit = a.pit | 0;
    if (!pitsOf(s).includes(pit)) throw new Error('Choose one of your own pits');
    if (!g.board[pit]) throw new Error('That pit is empty');
    const r = sow(g.board, s, pit);
    g.board = r.board; g.plies++;
    g.last = { side: s, pit, lastPit: r.lastPit, capture: r.capture, again: r.again };
    C.log(g, `${p.name} sows pit ${pit < 7 ? pit + 1 : pit - 6}${r.capture ? ` and captures ${r.capture}` : ''}${r.again ? ' — and moves again' : ''}.`);
    if (r.ended) finish(g);
    else if (!r.again) g.turn = 1 - s;
    g.seq++;
  }
  function view(g, pid) {
    return {
      phase: g.phase, seq: g.seq, me: pid, options: g.options, log: g.log.slice(-60), results: g.results, winner: g.winner, resultText: g.resultText,
      actors: actors(g), board: g.board, turn: g.turn, mySide: g.players.findIndex(p => p.id === pid), last: g.last,
      players: g.players.map((p, i) => Object.assign(C.pub(p), { store: g.board[STORE[i]] || 0 })),
    };
  }
  return { OPTIONS, MIN_PLAYERS, MAX_PLAYERS, STORE, newGame, addPlayer, start, act, view, actors, rematch, sow, moves, pitsOf, opposite };
})();
if (typeof module !== 'undefined') module.exports = Engine;
