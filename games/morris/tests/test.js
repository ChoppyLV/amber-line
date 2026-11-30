// Nine Men's Morris: bot games with invariants + unit tests (board graph, mills, removal rule, moving, flying, end).
'use strict';
const T = require('../../../shared/testkit.js')('morris');
const { E, B, check, throws } = T;
B.CFG.mobility = false;   // faster bot for the games below

// ---------------- invariants ----------------
let prevMen = null;
function invariant(g, step) {
  if (step === 1) prevMen = null;
  const men = c => g.hand[c] + g.cells.filter(v => v === c).length;
  if (men('w') > 9 || men('b') > 9 || g.hand.w < 0 || g.hand.b < 0) return 'too many men';
  if (prevMen && (men('w') > prevMen.w || men('b') > prevMen.b)) return 'men came back';
  if (prevMen && (prevMen.w - men('w')) + (prevMen.b - men('b')) > 1) return 'more than one man removed at once';
  prevMen = { w: men('w'), b: men('b') };
  return null;
}
T.sims({ n: 300, sizes: [2], options: [{ flying: 'on' }, { flying: 'off' }], invariant, onEnd: () => { prevMen = null; return null; }, replays: 20 });

// ---------------- unit tests ----------------
check('board: 24 points, 32 links, 16 mills', E.ADJ.length === 24 && E.ADJ.reduce((s, a) => s + a.length, 0) === 64 && E.MILLS.length === 16);
check('board: corners have 2 neighbours, outer/inner midpoints 3, middle midpoints 4', E.ADJ[0].length === 2 && E.ADJ[1].length === 3 && E.ADJ[9].length === 4 && E.ADJ[17].length === 3);
function game(cells, turn, hand, opts) {
  const g = E.newGame(opts); E.addPlayer(g, 'p0', 'A', 'a', true); E.addPlayer(g, 'p1', 'B', 'b', true); E.start(g, 1);
  if (cells) { g.cells = Array(24).fill(null); Object.entries(cells).forEach(([i, v]) => g.cells[+i] = v); }
  if (turn) g.turn = turn; if (hand) g.hand = hand;
  return g;
}
const id = (g, c) => g.players[c === 'w' ? g.white : 1 - g.white].id;
{ // placing a mill → remove, not from a mill unless all are in mills
  const g = game({ 0: 'w', 1: 'w', 8: 'b', 9: 'b', 10: 'b', 20: 'b' }, 'w', { w: 7, b: 5 });
  E.act(g, id(g, 'w'), { type: 'place', at: 2 });
  check('mill: three in a row → remove', g.removing && E.actors(g).join() === id(g, 'w'));
  check('mill: must remove before anything else', throws(() => E.act(g, id(g, 'w'), { type: 'place', at: 5 })));
  check('remove: not a man in a mill while others are free', throws(() => E.act(g, id(g, 'w'), { type: 'remove', at: 9 })));
  E.act(g, id(g, 'w'), { type: 'remove', at: 20 });
  check('remove: a free man', g.cells[20] === null && g.turn === 'b' && !g.removing);
  const h = game({ 8: 'b', 9: 'b', 10: 'b', 0: 'w', 1: 'w' }, 'w', { w: 7, b: 6 });
  E.act(h, id(h, 'w'), { type: 'place', at: 2 });
  check('remove: from a mill when every man is in one', E.removable(h.cells, 'w').length === 3);
}
{ // moving along lines; flying with 3
  const g = game({ 0: 'w', 4: 'w', 12: 'w', 13: 'w', 8: 'b', 6: 'b', 22: 'b', 15: 'b' }, 'w', { w: 0, b: 0 });
  check('move: only to adjacent empty points', throws(() => E.act(g, id(g, 'w'), { type: 'move', from: 0, to: 2 })));
  E.act(g, id(g, 'w'), { type: 'move', from: 0, to: 1 });
  check('move: along a line', g.cells[1] === 'w' && g.cells[0] === null);
  const f = game({ 0: 'w', 4: 'w', 12: 'w', 8: 'b', 6: 'b', 22: 'b', 15: 'b' }, 'w', { w: 0, b: 0 });
  check('flying: with 3 men, any empty point', E.steps(f, 'w').some(s => s.from === 0 && s.to === 20));
  const nf = game({ 0: 'w', 4: 'w', 12: 'w', 8: 'b', 6: 'b', 22: 'b', 15: 'b' }, 'w', { w: 0, b: 0 }, { flying: 'off' });
  check('flying: off → still along lines', !E.steps(nf, 'w').some(s => s.from === 0 && s.to === 20));
}
{ // the end: down to 2 men; blocked
  const m = game({ 0: 'w', 1: 'w', 3: 'w', 8: 'b', 12: 'b', 20: 'b' }, 'w', { w: 0, b: 0 });
  E.act(m, id(m, 'w'), { type: 'move', from: 3, to: 2 });
  E.act(m, id(m, 'w'), { type: 'remove', at: 20 });
  check('end: opponent down to 2 men loses', m.phase === 'over' && m.winner === id(m, 'w'));
  const b = game({ 0: 'b', 1: 'w', 7: 'w', 2: 'b', 3: 'w', 16: 'w', 20: 'w' }, 'w', { w: 0, b: 0 }, { flying: 'off' });   // 3 black men would fly otherwise
  // black at 0 (neighbours 1 and 7, both white) and at 2 (neighbours 1 and 3, both white) — plus a third black man boxed in
  b.cells[23] = 'b'; b.cells[22] = 'w'; b.cells[15] = 'w';   // inner LM 23: neighbours 22, 16 and 15
  E.act(b, id(b, 'w'), { type: 'move', from: 20, to: 21 });
  check('end: a player who cannot move loses', b.phase === 'over' && b.winner === id(b, 'w'), b.resultText);
}
T.done();
