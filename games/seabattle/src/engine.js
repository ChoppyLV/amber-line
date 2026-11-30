// Sea Battle (2 players), the classic Russian fleet on 10 × 10. Pure, host-authoritative engine on shared/core.js
// + shared/board.js. view() hides the opponent's ships (only your shots and sunk ships are shown).
//
// Fleet: one 4-decker, two 3-deckers, three 2-deckers, four 1-deckers, straight, not touching each other — not
// even at the corners. Both players set up their fleet (or let it be placed at random), then take turns firing at
// a square of the enemy's sea. A hit lets you fire again; a miss passes the turn. When a ship is sunk, the squares
// around it are marked too (no ship can be there). Sink the whole enemy fleet to win.
const Engine = (function () {
  'use strict';
  const C = typeof Core !== 'undefined' ? Core : require('../../../shared/core.js');
  const Bd = typeof Board !== 'undefined' ? Board : require('../../../shared/board.js');
  const MIN_PLAYERS = 2, MAX_PLAYERS = 2, N = 10;
  const FLEET = [4, 3, 3, 2, 2, 2, 1, 1, 1, 1];
  const OPTIONS = [];

  const newGame = options => C.base(OPTIONS, options, { fleets: [null, null], shots: [{}, {}], turn: 0, last: null, ready: [false, false] });
  const addPlayer = (g, id, name, token, bot) => C.addPlayer(g, id, name, token, bot, MAX_PLAYERS);
  const rematch = g => C.rematch(g, newGame, addPlayer);

  // ships as { x, y, len, dir: 'h' | 'v' } → cells, or an error text
  function shipCells(s) {
    const out = [];
    for (let k = 0; k < s.len; k++) { const x = s.x + (s.dir === 'h' ? k : 0), y = s.y + (s.dir === 'v' ? k : 0); if (!Bd.inside(x, y, N, N)) return null; out.push(Bd.idx(x, y, N)); }
    return out;
  }
  function checkFleet(ships) {
    if (!Array.isArray(ships) || ships.length !== FLEET.length) return 'The fleet is 10 ships: 1 × 4, 2 × 3, 3 × 2, 4 × 1';
    const lens = ships.map(s => s && s.len | 0).sort((a, b) => b - a);
    if (lens.join() !== FLEET.join()) return 'The fleet is 1 × 4, 2 × 3, 3 × 2 and 4 × 1 decks';
    const owner = Array(N * N).fill(-1);
    for (let k = 0; k < ships.length; k++) {
      const s = ships[k]; if (!['h', 'v'].includes(s.dir) || !Number.isInteger(s.x) || !Number.isInteger(s.y)) return 'Bad ship';
      const cells = shipCells(s); if (!cells) return 'A ship sticks out of the sea';
      for (const i of cells) {
        if (owner[i] >= 0) return 'Ships overlap';
        for (const j of Bd.neighbours(i, N, N, Bd.DIRS8)) if (owner[j] >= 0 && owner[j] !== k) return 'Ships may not touch, not even at the corners';
        owner[i] = k;
      }
      // the rest of this ship's cells are checked against earlier ships only; check later ships when they come
    }
    return null;
  }
  // a random legal fleet (rand() → [0, 1))
  function randomFleet(rand) {
    for (;;) {
      const ships = [], used = Array(N * N).fill(false), near = Array(N * N).fill(false);
      let ok = true;
      for (const len of FLEET) {
        let placed = false;
        for (let tries = 0; tries < 200 && !placed; tries++) {
          const dir = rand() < 0.5 ? 'h' : 'v', x = Math.floor(rand() * N), y = Math.floor(rand() * N), s = { x, y, len, dir }, cells = shipCells(s);
          if (!cells || cells.some(i => near[i])) continue;
          cells.forEach(i => { used[i] = true; near[i] = true; Bd.neighbours(i, N, N, Bd.DIRS8).forEach(j => near[j] = true); });
          ships.push(s); placed = true;
        }
        if (!placed) { ok = false; break; }
      }
      if (ok) return ships;
    }
  }
  const build = ships => ships.map(s => ({ ship: s, cells: shipCells(s), hits: [] }));
  const sunk = f => f.hits.length === f.cells.length;

  function start(g, seed) {
    if (g.phase !== 'lobby') throw new Error('Already started');
    if (g.players.length !== 2) throw new Error('Sea Battle needs 2 players');
    C.seedGame(g, seed);
    g.turn = C.randInt(g, 2); g.phase = 'place';
    C.log(g, 'Set up your fleets. ' + g.players[g.turn].name + ' will fire first.');
  }
  function actors(g) {
    if (g.phase === 'place') return g.players.filter((p, i) => !g.ready[i]).map(p => p.id);
    if (g.phase === 'play') return [g.players[g.turn].id];
    return [];
  }
  function finish(g, w) {
    g.phase = 'over';
    const afloat = i => g.fleets[i].filter(f => !sunk(f)).length;
    g.results = [w, 1 - w].map((i, k) => ({ id: g.players[i].id, name: g.players[i].name, place: k + 1, score: afloat(i), detail: `${afloat(i)} ship${afloat(i) === 1 ? '' : 's'} afloat` }));
    g.winner = g.players[w].id;
    g.resultText = `${g.players[w].name} sinks the whole fleet and wins!`;
    C.log(g, g.resultText);
  }
  function act(g, pid, a) {
    if (C.lobbyAct(g, pid, a, OPTIONS, MAX_PLAYERS, addPlayer)) return;
    const p = C.player(g, pid), i = g.players.indexOf(p);
    if (g.phase === 'place') {
      if (g.ready[i]) throw new Error('Your fleet is ready — waiting for the other player');
      let ships;
      if (a.type === 'random') ships = randomFleet(() => C.rnd(g));
      else if (a.type === 'place') { ships = (a.ships || []).map(s => ({ x: s.x | 0, y: s.y | 0, len: s.len | 0, dir: s.dir })); const err = checkFleet(ships); if (err) throw new Error(err); }
      else throw new Error('Set up your fleet');
      g.fleets[i] = build(ships); g.ready[i] = true;
      C.log(g, `${p.name}'s fleet is ready.`);
      if (g.ready[0] && g.ready[1]) { g.phase = 'play'; C.log(g, `${g.players[g.turn].name} fires first.`); }
    } else if (g.phase === 'play') {
      if (i !== g.turn) throw new Error('Not your turn');
      if (a.type !== 'shoot') throw new Error('Fire at a square');
      const at = a.at | 0, shots = g.shots[i];
      if (at < 0 || at >= N * N) throw new Error('Off the map');
      if (shots[at]) throw new Error('You already know that square');
      const target = g.fleets[1 - i].find(f => f.cells.includes(at));
      const name = Bd.xy(at, N), sq = 'ABCDEFGHIK'[name[0]] + (name[1] + 1);
      if (!target) { shots[at] = 'miss'; g.turn = 1 - i; g.last = { by: i, at, result: 'miss' }; C.log(g, `${p.name}: ${sq} — miss.`); }
      else {
        target.hits.push(at); shots[at] = 'hit';
        if (sunk(target)) {
          target.cells.forEach(c => { shots[c] = 'sunk'; Bd.neighbours(c, N, N, Bd.DIRS8).forEach(j => { if (!shots[j]) shots[j] = 'miss'; }); });
          g.last = { by: i, at, result: 'sunk', len: target.cells.length };
          C.log(g, `${p.name}: ${sq} — sunk a ${target.cells.length}-decker!`);
          if (g.fleets[1 - i].every(sunk)) { finish(g, i); g.seq++; return; }
        } else { g.last = { by: i, at, result: 'hit' }; C.log(g, `${p.name}: ${sq} — hit!`); }
      }
    } else throw new Error('The game is not running');
    g.seq++;
  }
  function view(g, pid) {
    const me = g.players.findIndex(p => p.id === pid), over = g.phase === 'over';
    const fleetView = i => g.fleets[i] ? g.fleets[i].map(f => ({ cells: f.cells, hits: f.hits, sunk: sunk(f) })).filter(f => i === me || over || f.sunk) : null;
    return {
      phase: g.phase, seq: g.seq, me: pid, options: g.options, log: g.log.slice(-60), results: g.results, winner: g.winner, resultText: g.resultText,
      actors: actors(g), turn: g.players[g.turn] ? g.players[g.turn].id : null, ready: g.ready, last: g.last, mySeat: me, n: N,
      players: g.players.map((p, i) => Object.assign(C.pub(p), { fleet: fleetView(i), shots: g.shots[i], afloat: g.fleets[i] ? g.fleets[i].filter(f => !sunk(f)).length : 10 })),
    };
  }
  return { OPTIONS, MIN_PLAYERS, MAX_PLAYERS, N, FLEET, newGame, addPlayer, start, act, view, actors, rematch, checkFleet, randomFleet, shipCells };
})();
if (typeof module !== 'undefined') module.exports = Engine;
