// Ludo, Russian "Не сердись" rules (2–4 players). Pure, host-authoritative engine on shared/core.js.
// Nothing is hidden. The die is rolled with the game's seeded rng.
//
// Each player has 4 pawns in a yard, a start square on a 40-square track and a home lane of 4 squares.
// On your turn roll the die and move one pawn that many squares. A 6 brings a pawn from the yard to your start
// square, and after a 6 you roll again. While you have no pawn on the track you get up to 3 rolls to get a 6.
// You can't land on your own pawn; landing on another player's pawn sends it back to its yard.
// After a full lap a pawn enters its home lane; it needs the exact count and can't jump over pawns in the lane.
// Musts: on a 6 you must bring a pawn out if you can; a pawn on your start square must move on while pawns wait
// in the yard. Option: captures are compulsory. The first player with all 4 pawns home wins (option: play on
// for every place).
const Engine = (function () {
  'use strict';
  const C = typeof Core !== 'undefined' ? Core : require('../../../shared/core.js');
  const MIN_PLAYERS = 2, MAX_PLAYERS = 4, TRACK = 40, LANE = 4, END = TRACK + LANE - 1;
  const OPTIONS = [
    { key: 'finish', label: 'Game ends', values: [['first', 'First player home', 'The first player with all 4 pawns home wins'], ['all', 'Play for every place', 'Play on until only one player is left']], def: 'first' },
    { key: 'capture', label: 'Captures', values: [['free', 'Optional', 'You may capture or not'], ['must', 'Compulsory', 'If you can capture, you must']], def: 'free' },
  ];
  const COLOURS = ['red', 'blue', 'yellow', 'green'];
  const seatsFor = n => n === 2 ? [0, 2] : n === 3 ? [0, 1, 2] : [0, 1, 2, 3];

  const newGame = options => C.base(OPTIONS, options, { turn: 0, die: 0, rolled: false, tries: 0, done: [], lastMove: null, moves: null });
  const addPlayer = (g, id, name, token, bot) => C.addPlayer(g, id, name, token, bot, MAX_PLAYERS, () => ({ pawns: [-1, -1, -1, -1], colour: 0 }));
  const rematch = g => C.rematch(g, newGame, addPlayer);

  // absolute track square of a pawn at relative position rel (0..39) for colour c
  const abs = (c, rel) => (c * 10 + rel) % TRACK;
  const onTrack = rel => rel >= 0 && rel < TRACK;
  // who stands on absolute square a: { pi, k } or null
  function occupant(g, a) {
    for (let pi = 0; pi < g.players.length; pi++) { const p = g.players[pi]; for (let k = 0; k < 4; k++) if (onTrack(p.pawns[k]) && abs(p.colour, p.pawns[k]) === a) return { pi, k }; }
    return null;
  }
  // all legal moves for player pi with roll r: [{ k, from, to, capture: {pi,k}|null }]
  function movesFor(g, pi, r) {
    const p = g.players[pi], out = [];
    for (let k = 0; k < 4; k++) {
      const from = p.pawns[k];
      let to;
      if (from === -1) { if (r !== 6) continue; to = 0; }
      else { to = from + r; if (to > END) continue; }
      if (to >= TRACK) {           // home lane: exact, no jumping over own pawns
        let ok = true; for (let s = Math.max(TRACK, from + 1); s <= to; s++) if (p.pawns.includes(s)) ok = false;
        if (!ok) continue;
        out.push({ k, from, to, capture: null });
        continue;
      }
      if (p.pawns.some((q, j) => j !== k && q === to)) continue;          // own pawn there
      const occ = occupant(g, abs(p.colour, to));
      out.push({ k, from, to, capture: occ && occ.pi !== pi ? occ : null });
    }
    // musts: bring a pawn out on a 6; clear the start square while pawns wait in the yard
    const yard = p.pawns.includes(-1);
    if (r === 6 && yard) { const outs = out.filter(m => m.from === -1); if (outs.length) return outs; }
    if (yard) { const clear = out.filter(m => m.from === 0); if (clear.length) return clear; }
    if (g.options.capture === 'must') { const caps = out.filter(m => m.capture); if (caps.length) return caps; }
    return out;
  }
  const home = p => p.pawns.every(x => x >= TRACK);
  const progress = p => p.pawns.reduce((s, x) => s + x + 1, 0);

  function start(g, seed) {
    if (g.phase !== 'lobby') throw new Error('Already started');
    if (g.players.length < MIN_PLAYERS) throw new Error(`Need at least ${MIN_PLAYERS} players`);
    C.seedGame(g, seed);
    const seats = seatsFor(g.players.length);
    g.players.forEach((p, i) => { p.colour = seats[i]; p.pawns = [-1, -1, -1, -1]; });
    g.turn = C.randInt(g, g.players.length);
    g.phase = 'play'; g.rolled = false; g.tries = 0;
    C.log(g, `${g.players[g.turn].name} rolls first.`);
  }
  const actors = g => g.phase === 'play' ? [g.players[g.turn].id] : [];
  function nextPlayer(g) {
    const n = g.players.length;
    for (let k = 1; k <= n; k++) { const j = (g.turn + k) % n; if (!g.done.includes(g.players[j].id)) { g.turn = j; break; } }
    g.rolled = false; g.tries = 0; g.moves = null;
  }
  function finish(g) {
    g.phase = 'over';
    const rest = g.players.filter(p => !g.done.includes(p.id)).sort((a, b) => progress(b) - progress(a));
    const order = g.done.map(id => g.players.find(p => p.id === id)).concat(rest);
    g.results = order.map((p, k) => ({ id: p.id, name: p.name, place: k + 1, score: p.pawns.filter(x => x >= TRACK).length, detail: g.done.includes(p.id) ? 'all home' : `${p.pawns.filter(x => x >= TRACK).length} home, ${p.pawns.filter(onTrack).length} on the track` }));
    g.winner = g.done[0];
    g.resultText = `${g.players.find(p => p.id === g.winner).name} gets all four pawns home first!`;
    C.log(g, g.resultText);
  }

  function act(g, pid, a) {
    if (C.lobbyAct(g, pid, a, OPTIONS, MAX_PLAYERS, addPlayer)) return;
    if (g.phase !== 'play') throw new Error('The game is not running');
    const p = C.player(g, pid), i = g.players.indexOf(p);
    if (i !== g.turn) throw new Error('Not your turn');
    if (a.type === 'roll') {
      if (g.rolled) throw new Error('Move a pawn first');
      g.die = 1 + C.randInt(g, 6); g.rolled = true; g.tries++;
      const ms = movesFor(g, i, g.die);
      C.log(g, `${p.name} rolls ${g.die}.`);
      if (ms.length) { g.moves = ms; }
      else {
        g.rolled = false; g.moves = null;
        const stuck = !p.pawns.some(onTrack);
        if (g.die === 6) { /* roll again */ }
        else if (stuck && g.tries < 3) { /* up to 3 tries while no pawn is on the track */ }
        else { C.log(g, `${p.name} cannot move.`); nextPlayer(g); }
      }
    } else if (a.type === 'move') {
      if (!g.rolled || !g.moves) throw new Error('Roll first');
      const m = g.moves.find(x => x.k === (a.pawn | 0));
      if (!m) throw new Error('That pawn cannot move');
      p.pawns[m.k] = m.to;
      if (m.capture) { const v = g.players[m.capture.pi]; v.pawns[m.capture.k] = -1; C.log(g, `${p.name} knocks ${v.name}'s pawn back to the yard!`); }
      else C.log(g, m.from === -1 ? `${p.name} brings a pawn out.` : m.to >= TRACK ? `${p.name} moves a pawn into the home lane.` : `${p.name} moves ${g.die}.`);
      g.lastMove = { pid, colour: p.colour, from: m.from, to: m.to, capture: m.capture ? { id: g.players[m.capture.pi].id } : null };
      g.rolled = false; g.moves = null;
      if (home(p)) {
        g.done.push(pid); C.log(g, `${p.name} has all four pawns home!`);
        const left = g.players.length - g.done.length;
        if (g.options.finish === 'first' || left <= 1) { if (left === 1) g.done.push(g.players.find(q => !g.done.includes(q.id)).id); finish(g); g.seq++; return; }
        nextPlayer(g);
      } else if (g.die === 6) { g.tries = 0; }
      else nextPlayer(g);
    } else throw new Error('Unknown action');
    g.seq++;
  }

  function view(g, pid) {
    return {
      phase: g.phase, seq: g.seq, me: pid, options: g.options, log: g.log.slice(-60), results: g.results, winner: g.winner, resultText: g.resultText,
      actors: actors(g), turn: g.players[g.turn] ? g.players[g.turn].id : null, die: g.die, rolled: g.rolled, tries: g.tries, moves: g.moves, done: g.done, lastMove: g.lastMove,
      players: g.players.map(p => Object.assign(C.pub(p), { pawns: p.pawns, colour: p.colour, home: p.pawns.filter(x => x >= TRACK).length })),
    };
  }
  return { OPTIONS, MIN_PLAYERS, MAX_PLAYERS, TRACK, LANE, END, COLOURS, newGame, addPlayer, start, act, view, actors, rematch, movesFor, abs, occupant, seatsFor };
})();
if (typeof module !== 'undefined') module.exports = Engine;
