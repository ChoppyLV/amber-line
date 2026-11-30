// Russian checkers: bot games with invariants + unit tests for the tricky rules (compulsory and backward
// captures, flying kings, continuing captures, promotion mid-capture, no double jumps, blocked = lost).
'use strict';
const T = require('../../../shared/testkit.js')('checkers');
const { E, B, check, throws } = T;
B.CFG.depth = 2;   // faster bot for the games below

// ---------------- invariants ----------------
let prev = null;
function invariant(g, step) {
  if (step === 1) prev = null;
  const count = c => g.cells.filter(v => E.side(v) === c).length;
  const now = { w: count('w'), b: count('b') };
  if (g.cells.some((v, i) => v && !E.dark(i))) return 'a piece on a light square';
  if (now.w > 12 || now.b > 12) return 'too many pieces';
  if (prev && (now.w > prev.w || now.b > prev.b)) return 'pieces came back';
  if (prev && g.last && (prev.w + prev.b) - (now.w + now.b) !== g.last.caps.length) return 'captures do not match the pieces removed';
  if (g.cells.some((v, i) => v === 'w' && i < 8) || g.cells.some((v, i) => v === 'b' && i >= 56)) return 'a man on the far row was not crowned';
  prev = now;
  return null;
}
T.sims({ n: 300, sizes: [2], invariant, onEnd: () => { prev = null; return null; }, replays: 20 });

// ---------------- unit tests ----------------
const N = 8, at = s => (N - +s[1]) * N + 'abcdefgh'.indexOf(s[0]);
function board(pieces) { const c = Array(64).fill(null); Object.entries(pieces).forEach(([s, v]) => c[at(s)] = v); return c; }
const paths = ms => ms.map(m => m.path.map(E.sq).join('-')).sort();
{
  const c = E.setup();
  check('setup: 12 men each on dark squares', c.filter(v => v === 'w').length === 12 && c.filter(v => v === 'b').length === 12 && c.every((v, i) => !v || E.dark(i)));
  check('opening: 7 moves for white', E.legalMoves(c, 'w').length === 7);
}
{ // compulsory capture, men capture backwards
  const c = board({ c3: 'w', d4: 'b', g3: 'w' });
  check('capture: compulsory (no quiet moves offered)', paths(E.legalMoves(c, 'w')).join() === 'c3-e5');
  const back = board({ e5: 'w', d4: 'b' });
  check('capture: a man captures backwards', paths(E.legalMoves(back, 'w')).join() === 'e5-c3');
  const noBackMove = board({ e5: 'w' });
  check('move: a man moves only forwards', paths(E.legalMoves(noBackMove, 'w')).join() === 'e5-d6,e5-f6');
}
{ // multi-jump must continue; any sequence (not necessarily the longest)
  const c = board({ a1: 'w', b2: 'b', d4: 'b', f4: 'b' });
  const ms = paths(E.legalMoves(c, 'w'));
  check('capture: keeps jumping while it can', ms.join() === 'a1-c3-e5-g3', ms);
  const choice = board({ c1: 'w', d2: 'b', b2: 'b', f4: 'b' });
  const cm = paths(E.legalMoves(choice, 'w'));
  check('capture: free choice of sequence (short one allowed)', cm.includes('c1-a3') && cm.includes('c1-e3-g5'), cm);
}
{ // flying king: captures at a distance, chooses landing squares; must pick one that continues
  const c = board({ a1: 'W', d4: 'b' });
  const ms = paths(E.legalMoves(c, 'w'));
  check('king: captures from afar and lands on any square beyond', ms.join() === 'a1-e5,a1-f6,a1-g7,a1-h8', ms);
  const cont = board({ a1: 'W', c3: 'b', f4: 'b' });
  const cm = paths(E.legalMoves(cont, 'w'));
  check('king: must land where the capture continues', cm.every(p => p.startsWith('a1-e5-')) && cm.length >= 1, cm);
  const quiet = board({ a1: 'W', e5: 'w' });
  check('king: flies along empty diagonals', paths(E.legalMoves(quiet, 'w')).filter(p => p.startsWith('a1')).join() === 'a1-b2,a1-c3,a1-d4');
}
{ // promotion mid-capture: carries on as a king
  const d = board({ b6: 'w', c7: 'b', e7: 'b' });
  // b6 x c7 → d8 (crowned), then as king x e7 → f6 (and beyond: g5, h4)
  const ms = paths(E.legalMoves(d, 'w'));
  check('promotion: crowned mid-capture and continues as a king', ms.length && ms.every(p => p.startsWith('b6-d8-')), ms);
  const nc = d.slice(); E.apply(nc, E.legalMoves(d, 'w')[0]);
  check('promotion: ends as a king', nc.some(v => v === 'W') && !nc.some(v => v === 'b'));
}
{ // Turkish strike: a jumped piece stays until the end of the move and can't be jumped twice
  const c = board({ c1: 'W', d2: 'b', f4: 'b', d6: 'b', b4: 'b' });
  const ms = E.legalMoves(c, 'w');
  check('no double jump: every captured piece taken once', ms.every(m => new Set(m.caps).size === m.caps.length));
}
{ // blocked = lost
  const g = E.newGame(); E.addPlayer(g, 'p0', 'A', 'a', true); E.addPlayer(g, 'p1', 'B', 'b', true); E.start(g, 3);
  g.cells = board({ a1: 'w', b2: 'b', c3: 'b', h8: 'b' }); g.turn = 'b'; g.moves = E.legalMoves(g.cells, 'b');
  const bid = g.players[1 - g.white].id;
  E.act(g, bid, { type: 'move', path: g.moves.find(m => E.sq(m.path[0]) === 'h8').path });   // after it, the white man on a1 is blocked
  check('end: a player who cannot move loses', g.phase === 'over' && g.winner === bid, g.resultText);
  const h = E.newGame(); E.addPlayer(h, 'p0', 'A', 'a', true); E.addPlayer(h, 'p1', 'B', 'b', true); E.start(h, 3);
  const wid = h.players[h.white].id;
  check('turn: white moves first; a non-capture is refused when a capture exists', E.actors(h).join() === wid && throws(() => E.act(h, wid, { type: 'move', path: [at('a1'), at('b2')] })));
}
T.done();
