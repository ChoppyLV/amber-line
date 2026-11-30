// Go: bot games with invariants + unit tests for captures, suicide, ko, passing, dead stones and area scoring.
'use strict';
const T = require('../../../shared/testkit.js')('go');
const { E, check, throws } = T;
const Bd = require('../../../shared/board.js');

// ---------------- invariants ----------------
function invariant(g) {
  const n = g.n;
  if (g.cells.length !== n * n) return 'board size';
  const seen = new Set();   // one flood fill per group
  for (let i = 0; i < n * n; i++) if (g.cells[i] && !seen.has(i)) { const gr = Bd.group(g.cells, i, n, n); gr.stones.forEach(s => seen.add(s)); if (!gr.liberties.size) return 'a group without liberties on the board'; }
  return null;
}
function onEnd(g) {
  if (!g.score) return 'no score';
  const s = E.score(g.cells, g.n, g.dead, g.options.komi);
  if (s.b !== g.score.b || s.w !== g.score.w) return 'score mismatch';
  if (s.b + s.w - g.options.komi > g.n * g.n) return 'more points than the board has';
  return null;
}
T.sims({ n: 300, sizes: [2], options: [{ size: 9 }, { size: 9, komi: 6.5 }].concat(Array(26).fill({ size: 9 }), [{ size: 13 }, { size: 19 }]), invariant, onEnd, replays: 12, maxSteps: 3000 });

// ---------------- unit tests ----------------
// a 9×9 game with a set position; ascii rows: '.' empty, 'b', 'w'
function game(rows, turn, opts) {
  const g = E.newGame(Object.assign({ size: rows.length }, opts || {})); E.addPlayer(g, 'p0', 'A', 'a', true); E.addPlayer(g, 'p1', 'B', 'b', true); E.start(g, 1);
  g.cells = [].concat(...rows.map(r => r.split('').map(ch => ch === '.' ? null : ch))); g.turn = turn || 'b'; g.prev = null;
  return g;
}
const id = (g, c) => g.players[c === 'b' ? g.black : 1 - g.black].id;
const at = (g, x, y) => y * g.n + x;
{ // capture a single stone and a group
  const g = game(['.b...', 'bwb..', '.....', '.....', '.....']);
  E.act(g, id(g, 'b'), { type: 'play', at: at(g, 1, 2) });
  check('capture: last liberty removes the stone', g.cells[at(g, 1, 1)] === null && g.caps.b === 1);
  const h = game(['bww..', 'bww..', '.bb..', '.....', '.....']);
  E.act(h, id(h, 'b'), { type: 'play', at: at(h, 3, 0) });
  E.act(h, id(h, 'w'), { type: 'play', at: at(h, 4, 4) });
  E.act(h, id(h, 'b'), { type: 'play', at: at(h, 3, 1) });
  check('capture: a whole group', h.cells[at(h, 1, 0)] === null && h.cells[at(h, 2, 1)] === null && h.caps.b === 4);
}
{ // suicide
  const g = game(['.b...', 'b....', '.....', '.....', '.....'], 'w');
  check('suicide: not allowed', throws(() => E.act(g, id(g, 'w'), { type: 'play', at: 0 })));
  const h = game(['.bw..', 'bw...', 'w....', '.....', '.....'], 'w');
  E.act(h, id(h, 'w'), { type: 'play', at: 0 });
  check('suicide: allowed when it captures', h.cells[0] === 'w' && h.cells[1] === null && h.cells[5] === null);
}
{ // ko
  const g = game(['.bw..', 'bw.w.', '.bw..', '.....', '.....'], 'b');
  E.act(g, id(g, 'b'), { type: 'play', at: at(g, 2, 1) });   // black captures the white stone at (1,1)
  check('ko: the capture works', g.cells[at(g, 1, 1)] === null && g.caps.b === 1);
  check('ko: immediate retake is forbidden', throws(() => E.act(g, id(g, 'w'), { type: 'play', at: at(g, 1, 1) })));
  E.act(g, id(g, 'w'), { type: 'play', at: at(g, 4, 4) }); E.act(g, id(g, 'b'), { type: 'play', at: at(g, 4, 3) });
  E.act(g, id(g, 'w'), { type: 'play', at: at(g, 1, 1) });
  check('ko: retake allowed after a move elsewhere', g.cells[at(g, 1, 1)] === 'w' && g.cells[at(g, 2, 1)] === null);
}
{ // area scoring + komi
  const s = E.score(['b', 'b', null, 'w', 'w', null, 'b', null, 'w'].map(x => x), 3, [], 7.5);
  check('score: stones + surrounded empty points, komi to white', s.b === 3 + 0 && s.w === 3 + 7.5, s);
  const t = E.score([null, 'b', null, 'b', 'b', 'b', null, 'b', null], 3, [], 0.5);
  check('score: territory', t.b === 9 && t.w === 0.5);
  const d = E.score([null, 'b', null, 'b', 'w', 'b', null, 'b', null], 3, [4], 0.5);
  check('score: dead stones removed first', d.b === 9);
}
{ // passes → scoring phase, dead marking, accept, resume
  const g = game(['bbw..', '.bw..', 'bbw..', 'bbww.', '.bw..']);
  E.act(g, id(g, 'b'), { type: 'pass' }); E.act(g, id(g, 'w'), { type: 'pass' });
  check('pass: two passes → scoring', g.phase === 'score' && g.score);
  E.act(g, id(g, 'b'), { type: 'accept' });
  E.act(g, id(g, 'w'), { type: 'toggle', at: at(g, 0, 0) });
  check('dead: toggling a group marks all of it and resets acceptance', g.dead.length === 8 && !Object.keys(g.accepted).length);
  E.act(g, id(g, 'w'), { type: 'toggle', at: at(g, 0, 0) });
  check('dead: toggling again revives it', g.dead.length === 0);
  E.act(g, id(g, 'b'), { type: 'resume' });
  check('resume: back to play', g.phase === 'play' && g.passes === 0);
  E.act(g, id(g, g.turn), { type: 'pass' }); E.act(g, id(g, g.turn), { type: 'pass' });
  E.act(g, id(g, 'b'), { type: 'accept' }); E.act(g, id(g, 'w'), { type: 'accept' });
  check('end: both accept → result by area', g.phase === 'over' && g.results.length === 2 && g.score.b === 8 + 2 && g.score.w === 6 + 9 + 7.5, g.score);
}
{ // turn order, black first
  const g = E.newGame({ size: 13 }); E.addPlayer(g, 'p0', 'A', 'a', true); E.addPlayer(g, 'p1', 'B', 'b', true); E.start(g, 2);
  check('setup: board size option, black moves first', g.n === 13 && g.cells.length === 169 && E.actors(g).join() === g.players[g.black].id);
  check('play: only on your turn', throws(() => E.act(g, g.players[1 - g.black].id, { type: 'play', at: 0 })));
}
T.done();
