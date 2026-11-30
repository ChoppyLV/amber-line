// Nine Men's Morris (2 players). Pure, host-authoritative engine on shared/core.js. Nothing is hidden.
//
// 24 points on three nested squares joined at their midpoints. Each player has 9 men; white starts.
// 1) Placing: take turns placing a man on an empty point. 2) Moving: once all are placed, move a man along a line
// to an adjacent empty point. 3) Flying (lobby option, on by default): with only 3 men left you may move to any
// empty point. Every time you form a mill (three of your men in a row on a line) you remove one enemy man —
// not one that is in a mill, unless all of them are. You lose with fewer than 3 men, or when you can't move.
// Draw after 50 moves each without a mill, or 400 moves in all.
const Engine = (function () {
  'use strict';
  const C = typeof Core !== 'undefined' ? Core : require('../../../shared/core.js');
  const MIN_PLAYERS = 2, MAX_PLAYERS = 2, MEN = 9;
  const OPTIONS = [{ key: 'flying', label: 'Flying', values: [['on', 'With 3 men you fly', 'A player down to 3 men may move to any empty point'], ['off', 'No flying', 'Always move along the lines']], def: 'on' }];
  // point i = square * 8 + k; k = 0 TL, 1 TM, 2 TR, 3 RM, 4 BR, 5 BM, 6 BL, 7 LM; square 0 outer, 1 middle, 2 inner
  const ADJ = Array.from({ length: 24 }, () => []);
  const link = (a, b) => { ADJ[a].push(b); ADJ[b].push(a); };
  for (let s = 0; s < 3; s++) for (let k = 0; k < 8; k++) link(s * 8 + k, s * 8 + (k + 1) % 8);
  for (const k of [1, 3, 5, 7]) { link(k, 8 + k); link(8 + k, 16 + k); }
  const MILLS = [];
  for (let s = 0; s < 3; s++) for (const k of [0, 2, 4, 6]) MILLS.push([s * 8 + k, s * 8 + k + 1, s * 8 + (k + 2) % 8]);
  for (const k of [1, 3, 5, 7]) MILLS.push([k, 8 + k, 16 + k]);
  const opp = c => c === 'w' ? 'b' : 'w';
  const inMill = (cells, i) => !!cells[i] && MILLS.some(m => m.includes(i) && m.every(j => cells[j] === cells[i]));
  const makesMill = (cells, i) => MILLS.some(m => m.includes(i) && m.every(j => cells[j] === cells[i]));

  const newGame = options => C.base(OPTIONS, options, { cells: [], turn: 'w', white: 0, hand: { w: MEN, b: MEN }, removing: false, quiet: 0, plies: 0, last: null });
  const addPlayer = (g, id, name, token, bot) => C.addPlayer(g, id, name, token, bot, MAX_PLAYERS);
  const rematch = g => C.rematch(g, newGame, addPlayer);

  const onBoard = (cells, c) => cells.filter(v => v === c).length;
  const flying = (s, c) => s.options.flying === 'on' && s.hand[c] === 0 && onBoard(s.cells, c) === 3;
  // the step a player can take now (not counting a pending removal): [{ type: 'place', at } | { type: 'move', from, to }]
  function steps(s, c) {
    const out = [];
    if (s.hand[c] > 0) { s.cells.forEach((v, i) => { if (!v) out.push({ type: 'place', at: i }); }); return out; }
    const fly = flying(s, c);
    s.cells.forEach((v, i) => { if (v !== c) return; (fly ? s.cells.map((x, j) => j) : ADJ[i]).forEach(j => { if (!s.cells[j]) out.push({ type: 'move', from: i, to: j }); }); });
    return out;
  }
  // enemy men that may be removed after a mill by c
  function removable(cells, c) {
    const o = opp(c), all = cells.map((v, i) => i).filter(i => cells[i] === o), free = all.filter(i => !inMill(cells, i));
    return free.length ? free : all;
  }
  function applyStep(s, c, st) {
    if (st.type === 'place') { s.cells[st.at] = c; s.hand[c]--; return st.at; }
    s.cells[st.from] = null; s.cells[st.to] = c; return st.to;
  }
  const alive = (s, c) => s.hand[c] + onBoard(s.cells, c);

  function start(g, seed) {
    if (g.phase !== 'lobby') throw new Error('Already started');
    if (g.players.length !== 2) throw new Error('Morris needs 2 players');
    C.seedGame(g, seed);
    g.white = C.randInt(g, 2); g.cells = Array(24).fill(null); g.turn = 'w'; g.phase = 'play';
    C.log(g, `${g.players[g.white].name} plays white and starts.`);
  }
  const seatOf = (g, c) => c === 'w' ? g.white : 1 - g.white;
  const colourOf = (g, i) => i === g.white ? 'w' : 'b';
  const actors = g => g.phase === 'play' ? [g.players[seatOf(g, g.turn)].id] : [];
  function finish(g, wc, why) {
    g.phase = 'over';
    const w = wc ? seatOf(g, wc) : -1;
    g.results = g.players.map((p, i) => ({ id: p.id, name: p.name, place: w < 0 ? 1 : i === w ? 1 : 2, score: alive(g, colourOf(g, i)), detail: colourOf(g, i) === 'w' ? 'white' : 'black' })).sort((a, b) => a.place - b.place);
    g.winner = w < 0 ? null : g.players[w].id;
    g.resultText = w < 0 ? `A draw (${why}).` : `${g.players[w].name} wins — ${why}.`;
    C.log(g, g.resultText);
  }
  function endTurn(g) {
    const o = opp(g.turn);
    g.turn = o; g.plies++;
    if (alive(g, o) < 3) return finish(g, opp(o), 'the opponent is down to 2 men');
    if (!steps(g, o).length) return finish(g, opp(o), 'the opponent cannot move');
    if (g.quiet >= 100) return finish(g, null, '50 moves each without a mill');
    if (g.plies >= 400) return finish(g, null, 'move limit');
  }

  function act(g, pid, a) {
    if (C.lobbyAct(g, pid, a, OPTIONS, MAX_PLAYERS, addPlayer)) return;
    if (g.phase !== 'play') throw new Error('The game is not running');
    const p = C.player(g, pid), c = colourOf(g, g.players.indexOf(p));
    if (c !== g.turn) throw new Error('Not your turn');
    if (a.type === 'resign') { finish(g, opp(c), `${p.name} resigned`); g.seq++; return; }
    if (g.removing) {
      if (a.type !== 'remove') throw new Error('You made a mill: remove an enemy man');
      if (!removable(g.cells, c).includes(a.at)) throw new Error(g.cells[a.at] === opp(c) ? 'That man is in a mill — take another' : 'Choose an enemy man');
      g.cells[a.at] = null; g.removing = false; g.quiet = 0;
      g.last = Object.assign({}, g.last, { removed: a.at });
      C.log(g, `${p.name} removes a man.`);
      endTurn(g); g.seq++; return;
    }
    const st = steps(g, c).find(x => x.type === a.type && (a.type === 'place' ? x.at === a.at : x.from === a.from && x.to === a.to));
    if (!st) throw new Error(g.hand[c] ? 'Place a man on an empty point' : flying(g, c) ? 'Fly to an empty point' : 'Move along a line to an adjacent empty point');
    const at = applyStep(g, c, st);
    g.last = st.type === 'place' ? { at } : { from: st.from, to: st.to };
    g.quiet++;
    if (makesMill(g.cells, at)) { g.removing = true; C.log(g, `${p.name} makes a mill!`); }
    else endTurn(g);
    g.seq++;
  }

  function view(g, pid) {
    const me = g.players.findIndex(p => p.id === pid);
    return {
      phase: g.phase, seq: g.seq, me: pid, options: g.options, log: g.log.slice(-60), results: g.results, winner: g.winner, resultText: g.resultText,
      actors: actors(g), cells: g.cells, turn: g.turn, hand: g.hand, removing: g.removing, last: g.last, quiet: g.quiet,
      steps: g.phase === 'play' && !g.removing ? steps(g, g.turn) : [], removable: g.removing ? removable(g.cells, g.turn) : [],
      myColour: me >= 0 ? colourOf(g, me) : null, flying: g.phase === 'play' ? flying(g, g.turn) : false,
      players: g.players.map((p, i) => Object.assign(C.pub(p), { colour: colourOf(g, i), men: alive(g, colourOf(g, i)), inHand: g.hand[colourOf(g, i)] })),
    };
  }
  return { OPTIONS, MIN_PLAYERS, MAX_PLAYERS, MEN, ADJ, MILLS, newGame, addPlayer, start, act, view, actors, rematch, steps, removable, makesMill, inMill, applyStep, flying };
})();
if (typeof module !== 'undefined') module.exports = Engine;
