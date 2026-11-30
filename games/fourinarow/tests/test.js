// Four in a Row: bot games with invariants + unit tests (gravity, full column, wins in all four directions, draw).
'use strict';
const T = require('../../../shared/testkit.js')('fourinarow');
const { E, B, check, throws } = T;
B.CFG.depth = 3;   // faster bot for the games below (the page uses 6)

function invariant(g) {
  for (let i = 0; i < E.W * (E.H - 1); i++) if (g.cells[i] && !g.cells[i + E.W]) return 'a floating disc';
  const r = g.cells.filter(v => v === 'r').length, y = g.cells.filter(v => v === 'y').length;
  if (r - y !== 0 && r - y !== 1) return 'turns out of order';
  if (g.phase === 'play' && g.cells.some((v, i) => v && E.winLine(g.cells, i))) return 'four in a row but the game goes on';
  return null;
}
function onEnd(g) {
  if (g.winner) { if (!g.line || g.line.length < 4) return 'no winning line'; }
  else if (g.cells.some(v => !v)) return 'draw with empty squares';
  return null;
}
T.sims({ n: 300, sizes: [2], invariant, onEnd, replays: 20 });

function game() { const g = E.newGame(); E.addPlayer(g, 'p0', 'A', 'a', true); E.addPlayer(g, 'p1', 'B', 'b', true); E.start(g, 3); return g; }
const id = (g, c) => g.players[c === 'r' ? g.red : 1 - g.red].id;
const play = (g, cols) => cols.forEach(x => E.act(g, id(g, g.turn), { type: 'drop', col: x }));
{
  const g = game();
  check('turn: red starts', E.actors(g).join() === id(g, 'r'));
  play(g, [3, 3]);
  check('gravity: discs stack from the bottom', g.cells[5 * 7 + 3] === 'r' && g.cells[4 * 7 + 3] === 'y');
  play(g, [3, 3, 3, 3]);
  check('full column refused', throws(() => E.act(g, id(g, g.turn), { type: 'drop', col: 3 })));
  check('bad column refused', throws(() => E.act(g, id(g, g.turn), { type: 'drop', col: 7 })));
}
{ const g = game(); play(g, [0, 0, 1, 1, 2, 2, 3]); check('win: across', g.phase === 'over' && g.winner === id(g, 'r') && g.line.length === 4); }
{ const g = game(); play(g, [0, 1, 0, 1, 0, 1, 0]); check('win: down', g.phase === 'over' && g.winner === id(g, 'r')); }
{ const g = game(); play(g, [0, 1, 1, 2, 2, 3, 2, 3, 3, 6, 3]); check('win: diagonal up', g.phase === 'over' && g.winner === id(g, 'r'), g.resultText); }
{ const g = game(); play(g, [6, 5, 5, 4, 4, 3, 4, 3, 3, 0, 3]); check('win: diagonal down', g.phase === 'over' && g.winner === id(g, 'r'), g.resultText); }
{ // draw: the last square filled without four in a row
  const DRAW = 'yrryyrrryyrryyyrryyrrryyrryyyrryyrrryyrryy';   // a full board with no line of four (top row first)
  const g = game(); g.cells = DRAW.split('').map(ch => ch === 'r' ? 'r' : 'y'); g.cells[6] = null; g.turn = 'y';
  E.act(g, id(g, 'y'), { type: 'drop', col: 6 });
  check('draw: full board, nobody connects', g.phase === 'over' && g.winner === null && g.results.every(r => r.place === 1), g.resultText);
}
T.done();
