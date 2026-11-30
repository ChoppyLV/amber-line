// Ludo ("Не сердись"): bot games with invariants + unit tests (coming out, sixes, captures, musts, home lane).
'use strict';
const T = require('../../../shared/testkit.js')('ludo');
const { E, check, throws } = T;

// ---------------- invariants ----------------
function invariant(g) {
  const seen = new Map();
  for (const [pi, p] of g.players.entries()) {
    for (const x of p.pawns) {
      if (!Number.isInteger(x) || x < -1 || x > E.END) return 'pawn out of range ' + x;
      if (x >= 0 && x < E.TRACK) { const a = E.abs(p.colour, x); if (seen.has(a)) return 'two pawns on square ' + a; seen.set(a, pi); }
    }
    const lane = p.pawns.filter(x => x >= E.TRACK); if (new Set(lane).size !== lane.length) return 'two pawns on one home square';
  }
  if (g.phase === 'play' && g.done.includes(g.players[g.turn].id)) return 'turn on a finished player';
  if (g.moves) for (const m of g.moves) if (m.to > E.END) return 'move past the end';
  return null;
}
function onEnd(g) {
  const w = g.players.find(p => p.id === g.winner);
  if (!w || !w.pawns.every(x => x >= E.TRACK)) return 'winner does not have all pawns home';
  if (g.results.length !== g.players.length) return 'results';
  return null;
}
T.sims({ n: 300, sizes: [2, 3, 4], options: [{}, { capture: 'must' }, { finish: 'all' }], invariant, onEnd, maxSteps: 40000, replays: 20 });

// ---------------- unit tests ----------------
function game(n, pawns, options) {
  const g = E.newGame(options); for (let i = 0; i < n; i++) E.addPlayer(g, 'p' + i, 'P' + i, 'p' + i, true); E.start(g, 1);
  g.turn = 0; g.rolled = false; g.tries = 0;
  if (pawns) g.players.forEach((p, i) => { if (pawns[i]) p.pawns = pawns[i].slice(); });
  return g;
}
// force the next roll: try seeds of the rng until it gives r (the rng state is part of g)
function rollIs(g, r) { const save = g.rng; for (let s = 0; s < 5000; s++) { g.rng = (save + s * 7919) >>> 0; const t = JSON.parse(JSON.stringify(g)); const C = require('../../../shared/core.js'); if (1 + C.randInt(t, 6) === r) return; } throw new Error('no seed'); }
{
  const g = game(2);
  check('seats: 2 players sit opposite', g.players.map(p => p.colour).join() === '0,2');
  check('roll: only on your turn', throws(() => E.act(g, 'p1', { type: 'roll' })));
  rollIs(g, 3); E.act(g, 'p0', { type: 'roll' });
  check('3 tries: no pawn out, no 6 → roll again', g.turn === 0 && !g.rolled && g.tries === 1);
  rollIs(g, 2); E.act(g, 'p0', { type: 'roll' }); rollIs(g, 4); E.act(g, 'p0', { type: 'roll' });
  check('3 tries: then the turn passes', g.turn === 1 && g.tries === 0);
}
{
  const g = game(2);
  rollIs(g, 6); E.act(g, 'p0', { type: 'roll' });
  check('six: brings a pawn out', g.moves.length === 4 && g.moves.every(m => m.from === -1 && m.to === 0));
  E.act(g, 'p0', { type: 'move', pawn: 2 });
  check('six: roll again', g.turn === 0 && !g.rolled && g.players[0].pawns[2] === 0);
  rollIs(g, 6); E.act(g, 'p0', { type: 'roll' });
  check('must: clear the start square (can\'t bring another out onto it)', g.moves.length === 1 && g.moves[0].k === 2 && g.moves[0].to === 6);
}
{ // must bring out on a 6 even if other moves exist
  const g = game(2, [[-1, 12, -1, -1], [-1, -1, -1, -1]]);
  rollIs(g, 6); E.act(g, 'p0', { type: 'roll' });
  check('must: a 6 brings a pawn out when it can', g.moves.every(m => m.from === -1));
}
{ // capture + can't land on own pawn
  const g = game(2, [[5, 8, -1, -1], [15, -1, -1, -1]]);   // p1 colour 2 rel 15 → abs (20 + 15) % 40 = 35
  const g2 = game(2, [[5, 8, -1, -1], [-1, -1, -1, -1]]);
  g2.players[1].pawns[0] = 30;                          // abs (20 + 30) % 40 = 10 → 2 ahead of p0's pawn at 8
  rollIs(g2, 2); E.act(g2, 'p0', { type: 'roll' });
  const cap = g2.moves.find(m => m.k === 1);
  check('capture: landing on an opponent', cap && cap.capture && cap.capture.pi === 1);
  E.act(g2, 'p0', { type: 'move', pawn: 1 });
  check('capture: the victim goes back to the yard', g2.players[1].pawns[0] === -1 && g2.players[0].pawns[1] === 10);
  rollIs(g, 3); E.act(g, 'p0', { type: 'roll' });
  check('own pawn: can\'t land on it', !g.moves.some(m => m.k === 0 && m.to === 8));
}
{ // compulsory capture option
  const g = game(2, [[5, 8, -1, -1], [30, -1, -1, -1]], { capture: 'must' });
  g.players[0].pawns = [5, 8, 20, 22];
  rollIs(g, 2); E.act(g, 'p0', { type: 'roll' });
  check('option: captures are compulsory', g.moves.length === 1 && g.moves[0].capture);
}
{ // home lane: exact count, no jumping
  const g = game(2, [[38, 41, 20, 22], [-1, -1, -1, -1]]);
  rollIs(g, 5); E.act(g, 'p0', { type: 'roll' });
  check('lane: no overshooting past the last square', !g.moves.some(m => m.k === 0));
  const h = game(2, [[38, 41, 20, 22], [-1, -1, -1, -1]]);
  rollIs(h, 4); E.act(h, 'p0', { type: 'roll' });
  check('lane: no jumping over own pawns in the lane', !h.moves.some(m => m.k === 0));
  const k = game(2, [[38, 41, 20, 22], [-1, -1, -1, -1]]);
  rollIs(k, 2); E.act(k, 'p0', { type: 'roll' });
  check('lane: entering with the exact count', k.moves.some(m => m.k === 0 && m.to === 40));
}
{ // winning
  const g = game(2, [[41, 42, 43, 37], [-1, -1, -1, -1]]);
  rollIs(g, 3); E.act(g, 'p0', { type: 'roll' });
  E.act(g, 'p0', { type: 'move', pawn: 3 });
  check('end: all four home → winner', g.phase === 'over' && g.winner === 'p0' && g.results[0].id === 'p0');
}
T.done();
