// Reversi: bot games with invariants + unit tests (opening, flips in several directions, illegal moves, pass, end).
'use strict';
const T = require('../../../shared/testkit.js')('reversi');
const { E, B, check, throws } = T;
B.CFG.depth = 1;   // faster bot for the games below (the page uses 3)

let prev = null;
function invariant(g, step) {
  if (step === 1) prev = null;
  const n = g.cells.filter(Boolean).length;
  if (prev !== null && n !== prev + 1) return 'discs on the board did not grow by one';
  prev = n;
  if (g.last && g.last.flipped.some(i => g.cells[i] !== g.last.colour)) return 'a flipped disc has the wrong colour';
  return null;
}
function onEnd(g) {
  prev = null;
  if (E.moves(g.cells, 'b').length || E.moves(g.cells, 'w').length) return 'ended while a move was possible';
  const top = g.results[0]; if (g.winner && top.score < g.results[1].score) return 'winner has fewer discs';
  return null;
}
T.sims({ n: 300, sizes: [2], invariant, onEnd, replays: 20 });

const at = s => (+s[1] - 1) * 8 + 'abcdefgh'.indexOf(s[0]);
const board = o => { const c = Array(64).fill(null); Object.entries(o).forEach(([s, v]) => c[at(s)] = v); return c; };
{
  const c = E.setup();
  check('opening: 2 + 2 discs, black has 4 moves', E.count(c, 'b') === 2 && E.count(c, 'w') === 2 && E.moves(c, 'b').length === 4);
  check('flip: a move flips the line it closes', E.flips(c, at('d3'), 'b').join() === String(at('d4')));
  check('flip: no flip = not legal', E.flips(c, at('a1'), 'b').length === 0 && E.flips(c, at('d4'), 'b').length === 0);
  const m = board({ d4: 'w', e4: 'w', f4: 'b', c5: 'w', c6: 'b', c4: null, d5: 'w', e6: 'b' });
  check('flip: several directions at once', E.flips(m, at('c4'), 'b').sort().join() === [at('d4'), at('e4'), at('c5'), at('d5')].sort().join(), E.flips(m, at('c4'), 'b'));
  check('flip: a line must end in your own disc', E.flips(board({ b1: 'w', c1: 'w' }), at('a1'), 'b').length === 0);
}
function game(cells, turn) { const g = E.newGame(); E.addPlayer(g, 'p0', 'A', 'a', true); E.addPlayer(g, 'p1', 'B', 'b', true); E.start(g, 2); if (cells) { g.cells = cells; g.turn = turn; } return g; }
const id = (g, c) => g.players[c === 'b' ? g.black : 1 - g.black].id;
{
  const g = game();
  check('turn: black first', E.actors(g).join() === id(g, 'b') && throws(() => E.act(g, id(g, 'w'), { type: 'play', at: at('d3') })));
  check('act: illegal square refused', throws(() => E.act(g, id(g, 'b'), { type: 'play', at: at('a1') })));
  E.act(g, id(g, 'b'), { type: 'play', at: at('d3') });
  check('act: flips and passes the turn', g.cells[at('d4')] === 'b' && g.turn === 'w');
  const e = game(board({ a1: 'b', b1: 'w' }), 'b');
  E.act(e, id(e, 'b'), { type: 'play', at: at('c1') });
  check('end: nobody can move → most discs wins', e.phase === 'over' && e.winner === id(e, 'b') && e.results[0].score === 3);
  // after black's c6 (flipping d7) white has no move but black has: white passes, black moves again
  const s = game(board({ c1: 'w', c2: 'w', b3: 'w', b5: 'w', f5: 'b', d7: 'w', e8: 'b' }), 'b');
  E.act(s, id(s, 'b'), { type: 'play', at: at('c6') });
  check('pass: no move → automatic pass, the same player moves again', s.phase === 'play' && s.turn === 'b' && s.passed === 'w' && E.actors(s).join() === id(s, 'b'));
}
T.done();
