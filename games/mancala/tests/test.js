// Mancala (Kalah): bot games with invariants + unit tests (sowing, skipping the opponent's store, extra turn,
// capture, no capture from an empty opposite pit, the end sweep).
'use strict';
const T = require('../../../shared/testkit.js')('mancala');
const { E, B, check, throws } = T;
B.CFG.depth = 4;   // faster bot for the games below

function invariant(g) {
  const total = g.board.reduce((a, b) => a + b, 0);
  if (total !== 12 * g.options.seeds) return 'seed count ' + total;
  if (g.board.some(x => x < 0 || !Number.isInteger(x))) return 'bad pit';
  return null;
}
function onEnd(g) {
  if (E.pitsOf(0).some(p => g.board[p]) && E.pitsOf(1).some(p => g.board[p])) return 'ended with seeds on both sides';
  if (E.pitsOf(0).concat(E.pitsOf(1)).some(p => g.board[p])) return 'seeds left in pits after the sweep';
  return null;
}
T.sims({ n: 300, sizes: [2], options: [{ seeds: 4 }, { seeds: 3 }, { seeds: 6 }], invariant, onEnd, replays: 20 });

const b0 = () => { const b = Array(14).fill(4); b[6] = 0; b[13] = 0; return b; };
{
  const r = E.sow(b0(), 0, 2);   // 4 seeds from pit 2 → 3, 4, 5, store
  check('sow: one seed per pit, last in the store → move again', r.board[2] === 0 && r.board[3] === 5 && r.board[6] === 1 && r.again);
  const b = b0(); b[5] = 10;
  const s = E.sow(b, 0, 5);
  check('sow: skips the opponent\'s store', s.board[13] === 0 && s.board[6] === 1 && s.board[0] === 5 && s.board[1] === 5 && !s.again, s.board);
  const c = Array(14).fill(0); c[0] = 1; c[1] = 0; c[11] = 5; c[3] = 2; c[8] = 1;
  const cr = E.sow(c, 0, 0);     // last seed in own empty pit 1; opposite (11) has 5
  check('capture: own empty pit + opposite seeds → both to the store', cr.capture === 6 && cr.board[6] === 6 && cr.board[1] === 0 && cr.board[11] === 0);
  const d = Array(14).fill(0); d[0] = 1; d[3] = 2; d[8] = 1;
  check('capture: not when the opposite pit is empty', E.sow(d, 0, 0).capture === 0);
  const e = Array(14).fill(0); e[5] = 1; e[9] = 3; e[12] = 2; e[6] = 20; e[13] = 10;
  const er = E.sow(e, 0, 5);     // last seed in the store, side 0 is then empty → side 1 sweeps
  check('end: an empty side ends the game, the other side sweeps', er.ended && er.board[13] === 15 && er.board[6] === 21 && !er.again);
}
{
  const g = E.newGame(); E.addPlayer(g, 'p0', 'A', 'a', true); E.addPlayer(g, 'p1', 'B', 'b', true); E.start(g, 4);
  const me = g.players[g.turn].id, mine = E.pitsOf(g.turn), theirs = E.pitsOf(1 - g.turn);
  check('act: only your own pits', throws(() => E.act(g, me, { type: 'sow', pit: theirs[0] })));
  check('act: only on your turn', throws(() => E.act(g, g.players[1 - g.turn].id, { type: 'sow', pit: theirs[0] })));
  const t = g.turn; E.act(g, me, { type: 'sow', pit: mine[2] });
  check('act: extra turn keeps the turn', g.turn === t);
  check('act: an empty pit is refused', throws(() => E.act(g, me, { type: 'sow', pit: mine[2] })));
}
T.done();
