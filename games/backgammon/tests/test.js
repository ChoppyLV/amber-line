// Backgammon: bot games with invariants + unit tests (entering, hitting, blocked points, max dice and larger die
// rules, doubles, bear-off exact/higher, gammon/backgammon, doubling cube, undo).
'use strict';
const T = require('../../../shared/testkit.js')('backgammon');
const { E, check, throws } = T;

// ---------------- invariants ----------------
function invariant(g) {
  let w = g.bar.w + g.off.w, b = g.bar.b + g.off.b;
  for (let p = 1; p <= 24; p++) { if (g.pts[p] > 0) w += g.pts[p]; else b -= g.pts[p]; }
  if (w !== 15 || b !== 15) return `checker count ${w}/${b}`;
  if (g.pts[0] || g.pts[25]) return 'checkers outside the points';
  if (g.cube.value < 1 || g.cube.value > 64) return 'cube out of range';
  if (g.phase === 'play' && g.dice.length && g.seqs && g.seqs.length && g.played.length > g.dice.length) return 'more moves than dice';
  return null;
}
function onEnd(g) {
  const w = g.players.find(p => p.id === g.winner), wc = g.players.indexOf(w) === g.white ? 'w' : 'b';
  if (g.off[wc] !== 15 && !g.log.some(l => l.includes('drops'))) return 'winner did not bear off';
  return null;
}
T.sims({ n: 300, sizes: [2], options: [{ cube: 'off' }, { cube: 'on' }], invariant, onEnd, replays: 20 });

// ---------------- unit tests ----------------
const empty = () => ({ pts: Array(26).fill(0), bar: { w: 0, b: 0 }, off: { w: 0, b: 0 } });
const seqStr = qs => qs.map(q => q.map(m => `${m.from}/${m.to}`).join(' ')).sort();
{
  const s = E.setup();
  check('setup: 15 each', s.filter(x => x > 0).reduce((a, b) => a + b, 0) === 15 && -s.filter(x => x < 0).reduce((a, b) => a + b, 0) === 15 && s[24] === 2 && s[1] === -2);
}
{ // entering from the bar first; blocked entry
  const s = empty(); s.bar.w = 1; s.pts[13] = 5; s.pts[22] = -2; s.pts[20] = -1; s.off.w = 9; s.pts[1] = -15 + 2 + 1 + 0; s.off.b = 0;
  const st = E.steps(s, 'w', 3);
  check('bar: blocked entry point (2+ enemy checkers)', st.length === 0);
  const st5 = E.steps(s, 'w', 5);
  check('bar: enter first, hitting a blot', st5.length === 1 && st5[0].from === 25 && st5[0].to === 20 && st5[0].hit);
  const ns = { pts: s.pts.slice(), bar: { ...s.bar }, off: { ...s.off } }; E.applyStep(ns, 'w', st5[0]);
  check('hit: the blot goes to the bar', ns.bar.b === 1 && ns.pts[20] === 1 && ns.bar.w === 0);
}
{ // must use both dice if possible
  const s = empty(); s.pts[10] = 1; s.pts[1] = -14; s.pts[4] = -1; s.pts[5] = -2; s.pts[7] = -0; s.off.w = 14;
  // white checker on 10 with 6-1: 10/4 is a hit (blot), 10/9 then 9/3 … every sequence should use both dice
  const qs = E.sequences(s, 'w', [6, 1]);
  check('dice: both dice used when possible', qs.length > 0 && qs.every(q => q.length === 2), seqStr(qs));
}
{ // only one die usable → the larger one if possible
  const s = empty(); s.pts[8] = 1; s.off.w = 14; s.pts[2] = -2; s.pts[3] = -2; s.pts[7] = -2; s.pts[24] = -9;   // 8: 6 → 2 (blocked), 1 → 7 (blocked)? set 5-6
  const s2 = empty(); s2.pts[13] = 1; s2.off.w = 14; s2.pts[7] = -2; s2.pts[3] = -2; s2.pts[24] = -11;   // 13 with 6-4: 13/7 blocked; 13/9 then 9/3 blocked → only one die
  const qs = E.sequences(s2, 'w', [6, 4]);
  check('dice: if only one die can be played, play it', qs.length && qs.every(q => q.length === 1 && q[0].die === 4), seqStr(qs));
  const s3 = empty(); s3.pts[20] = 1; s3.off.w = 14; s3.pts[13] = -2; s3.pts[10] = -2; s3.pts[24] = -11;   // 6-1? 20/14 then 14/13 blocked; 20/19 then 19/13 blocked → one die, either works → must use the 6
  const q3 = E.sequences(s3, 'w', [6, 1]);
  check('dice: either die alone → the larger must be used', q3.length && q3.every(q => q.length === 1 && q[0].die === 6), seqStr(q3));
}
{ // doubles: four moves
  const s = { pts: E.setup(), bar: { w: 0, b: 0 }, off: { w: 0, b: 0 } }; const qs = E.sequences(s, 'w', [3, 3, 3, 3]);
  check('doubles: four moves', qs.every(q => q.length === 4));
}
{ // bearing off: exact, or a larger die from the highest point only; not while a checker is outside
  const s = empty(); s.pts[5] = 2; s.pts[2] = 1; s.off.w = 12; s.pts[24] = -15;
  const st6 = E.steps(s, 'w', 6).map(m => `${m.from}/${m.to}`);
  check('bear-off: a larger die from the highest point', st6.includes('5/0') && !st6.includes('2/0'), st6);
  const st2 = E.steps(s, 'w', 2).map(m => `${m.from}/${m.to}`);
  check('bear-off: exact die', st2.includes('2/0') && st2.includes('5/3'), st2);
  const st4 = E.steps(s, 'w', 4).map(m => `${m.from}/${m.to}`);
  check('bear-off: a larger die can\'t take a lower checker while a higher one is there', !st4.includes('2/0') && st4.includes('5/1'), st4);
  const out = empty(); out.pts[5] = 2; out.pts[9] = 1; out.off.w = 12; out.pts[24] = -15;
  check('bear-off: not while a checker is outside home', !E.steps(out, 'w', 5).some(m => m.to === 0));
  const b = empty(); b.pts[20] = -1; b.off.b = 14; b.pts[1] = 15;
  check('bear-off: black bears off above 24', E.steps(b, 'b', 6).some(m => m.from === 20 && m.to === 25));
}
// a game in a set position, white to move with fixed dice
function game(setupFn, opts, dice) {
  const g = E.newGame(opts); E.addPlayer(g, 'p0', 'A', 'a', true); E.addPlayer(g, 'p1', 'B', 'b', true); E.start(g, 5);
  g.pts = Array(26).fill(0); g.bar = { w: 0, b: 0 }; g.off = { w: 0, b: 0 }; setupFn(g); g.turn = 'w'; g.dice = []; g.seqs = null; g.played = []; g.offered = false;
  if (dice) { g.dice = dice; g.seqs = E.sequences({ pts: g.pts, bar: g.bar, off: g.off }, 'w', dice); g.played = []; g.undo = { pts: g.pts.slice(), bar: { ...g.bar }, off: { ...g.off } }; }
  return g;
}
const wid = g => g.players[g.white].id, bid = g => g.players[1 - g.white].id;
{ // gammon / backgammon / single
  const gm = game(g => { g.pts[1] = 1; g.off.w = 14; g.pts[24] = -15; }, {}, [1, 2]);
  E.act(gm, wid(gm), { type: 'move', from: 1, to: 0, die: 2 });
  check('gammon: loser bore off none → 2 points', gm.phase === 'over' && gm.results[0].score === 2, gm.resultText);
  const bg = game(g => { g.pts[1] = 1; g.off.w = 14; g.pts[24] = -14; g.pts[3] = -1; }, {}, [1, 2]);
  E.act(bg, wid(bg), { type: 'move', from: 1, to: 0, die: 2 });
  check('backgammon: loser has a checker in the winner\'s home → 3 points', bg.results[0].score === 3, bg.resultText);
  const sg = game(g => { g.pts[1] = 1; g.off.w = 14; g.pts[24] = -10; g.off.b = 5; }, {}, [1, 2]);
  E.act(sg, wid(sg), { type: 'move', from: 1, to: 0, die: 2 });
  check('single game: 1 point', sg.results[0].score === 1);
}
{ // doubling cube
  const g = game(g => { g.pts[6] = 15; g.pts[19] = -15; }, { cube: 'on' });
  check('cube: double only before rolling', (() => { E.act(g, wid(g), { type: 'double' }); return g.offered; })());
  check('cube: the opponent must answer', E.actors(g).join() === bid(g) && throws(() => E.act(g, wid(g), { type: 'roll' })));
  E.act(g, bid(g), { type: 'take' });
  check('cube: take → value 2, owned by the taker', g.cube.value === 2 && g.cube.owner === 'b');
  check('cube: the non-owner cannot double', throws(() => E.act(g, wid(g), { type: 'double' })));
  const h = game(g => { g.pts[6] = 15; g.pts[19] = -15; }, { cube: 'on' });
  E.act(h, wid(h), { type: 'double' }); E.act(h, bid(h), { type: 'drop' });
  check('cube: drop → loses at the current stake', h.phase === 'over' && h.winner === wid(h) && h.results[0].score === 1);
  const off = game(g => { g.pts[6] = 15; g.pts[19] = -15; }, { cube: 'off' });
  check('cube: off → no doubling', throws(() => E.act(off, wid(off), { type: 'double' })));
}
{ // moves through act, undo
  const g = game(g => { g.pts[13] = 2; g.pts[6] = 13; g.pts[19] = -15; }, {}, [5, 3]);
  check('move: illegal step refused', throws(() => E.act(g, wid(g), { type: 'move', from: 6, to: 5, die: 5 })));
  E.act(g, wid(g), { type: 'move', from: 13, to: 8, die: 5 });
  E.act(g, wid(g), { type: 'undo' });
  check('undo: back to the start of the turn', g.pts[13] === 2 && g.pts[8] === 0 && g.played.length === 0);
  E.act(g, wid(g), { type: 'move', from: 13, to: 8, die: 5 }); E.act(g, wid(g), { type: 'move', from: 8, to: 5, die: 3 });
  check('turn: passes after both dice', g.turn === 'b' && g.dice.length === 0);
}
T.done();
