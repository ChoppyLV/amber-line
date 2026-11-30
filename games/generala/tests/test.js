// Generala / Yacht: bot games with invariants + unit tests for every box, served bonuses, rolls, the end.
'use strict';
const T = require('../../../shared/testkit.js')('generala');
const { E, B, check, throws } = T;
B.CFG.samples = 6;   // faster bot for the 320 games

// ---------------- invariants ----------------
let prev = null;
function invariant(g, step) {
  if (step === 1) prev = null;
  if (g.rolls < 0 || g.rolls > E.ROLLS) return 'rolls out of range';
  if (g.rolls && g.dice.some(v => v < 1 || v > 6)) return 'bad die';
  const filledNow = g.players.reduce((s, p) => s + Object.keys(p.sheet).length, 0);
  for (const p of g.players) for (const [c, v] of Object.entries(p.sheet)) if (!E.cats(g).some(x => x.id === c) || !(v >= 0)) return 'bad sheet entry ' + c;
  if (prev) {
    if (filledNow < prev.filled || filledNow > prev.filled + 1) return 'boxes filled out of turn';
    if (filledNow === prev.filled && prev.rolls && g.rolls === prev.rolls + 1) {   // a re-roll: held dice unchanged
      for (let k = 0; k < 5; k++) if (g.held[k] && g.dice[k] !== prev.dice[k]) return 'a held die changed';
    }
  }
  prev = { filled: filledNow, rolls: g.rolls, dice: g.dice.slice() };
  return null;
}
function onEnd(g) {
  prev = null;
  const instant = g.results[0] && g.results[0].detail;
  if (!instant && !g.players.every(p => E.filled(g, p))) return 'game ended with empty boxes';
  if (g.results.length !== g.players.length) return 'results do not list everyone';
  if (!instant && g.winner && g.results[0].score < Math.max(...g.players.map(p => E.total(g, p)))) return 'winner is not the top score';
  return null;
}
T.sims({ n: 320, sizes: [2, 3, 4, 5, 6, 7, 8, 2], options: [{ sheet: 'classic' }, { sheet: 'generala' }, { sheet: 'yacht' }, { sheet: 'generala', served: 'wins' }], invariant, onEnd, replays: 24 });

// ---------------- unit tests ----------------
function game(options, n) { const g = E.newGame(Object.assign({ sheet: 'generala' }, options)); for (let i = 0; i < (n || 2); i++) E.addPlayer(g, 'p' + i, 'P' + i, 'p' + i, true); E.start(g, 5); g.turn = 0; return g; }
const sc = (g, cat, d, served, sheet) => E.scoreFor(g, sheet || {}, cat, d, served);
{ // Generala sheet
  const g = game();
  check('gen: number boxes', sc(g, 'n3', [3, 3, 1, 3, 6]) === 9 && sc(g, 'n6', [1, 2, 3, 4, 5]) === 0);
  check('gen: straight both ways, +5 served', sc(g, 'straight', [5, 4, 3, 2, 1]) === 20 && sc(g, 'straight', [2, 3, 4, 5, 6], true) === 25 && sc(g, 'straight', [1, 2, 3, 4, 6]) === 0);
  check('gen: full house', sc(g, 'full', [2, 2, 5, 5, 5]) === 30 && sc(g, 'full', [2, 2, 5, 5, 5], true) === 35 && sc(g, 'full', [5, 5, 5, 5, 5]) === 0);
  check('gen: four of a kind (five counts)', sc(g, 'four', [4, 4, 4, 1, 4]) === 40 && sc(g, 'four', [4, 4, 4, 4, 4], true) === 45 && sc(g, 'four', [4, 4, 4, 1, 2]) === 0);
  check('gen: Generala 50', sc(g, 'generala', [6, 6, 6, 6, 6]) === 50 && sc(g, 'generala', [6, 6, 6, 6, 5]) === 0);
  check('gen: double only after a scored Generala', sc(g, 'double', [2, 2, 2, 2, 2], false, { generala: 50 }) === 100 && sc(g, 'double', [2, 2, 2, 2, 2], false, { generala: 0 }) === 0 && sc(g, 'double', [2, 2, 2, 2, 2]) === 0);
}
{ // Yacht sheet
  const g = game({ sheet: 'yacht' });
  check('yacht: full house = sum', sc(g, 'full', [2, 2, 5, 5, 5]) === 19 && sc(g, 'full', [2, 2, 5, 5, 6]) === 0);
  check('yacht: four of a kind = the four', sc(g, 'four', [3, 3, 3, 3, 6]) === 12 && sc(g, 'four', [3, 3, 3, 3, 3]) === 12);
  check('yacht: straights', sc(g, 'little', [1, 2, 3, 4, 5]) === 30 && sc(g, 'little', [2, 3, 4, 5, 6]) === 0 && sc(g, 'big', [6, 5, 4, 3, 2]) === 30);
  check('yacht: choice and Yacht', sc(g, 'choice', [1, 2, 3, 4, 6]) === 16 && sc(g, 'yacht', [1, 1, 1, 1, 1]) === 50);
  check('yacht: no served bonus', sc(g, 'full', [2, 2, 5, 5, 5], true) === 19);
  check('yacht: 12 boxes', E.cats(g).length === 12 && E.cats(game()).length === 11);
}
{ // rolling: 3 rolls max, held dice stay, must roll before scoring
  const g = game();
  check('roll: score needs a roll first', throws(() => E.act(g, 'p0', { type: 'score', cat: 'n1' })));
  check('roll: only on your turn', throws(() => E.act(g, 'p1', { type: 'roll' })));
  E.act(g, 'p0', { type: 'roll', hold: [true, true, true, true, true] });
  check('roll: the first roll ignores holds', g.rolls === 1 && g.held.every(h => !h));
  const d = g.dice.slice();
  check('roll: holding all five is not a roll', throws(() => E.act(g, 'p0', { type: 'roll', hold: [true, true, true, true, true] })));
  E.act(g, 'p0', { type: 'roll', hold: [true, false, true, false, false] });
  check('roll: held dice keep their values', g.dice[0] === d[0] && g.dice[2] === d[2] && g.rolls === 2);
  E.act(g, 'p0', { type: 'roll', hold: [] });
  check('roll: no fourth roll', throws(() => E.act(g, 'p0', { type: 'roll' })));
  g.dice = [1, 1, 2, 3, 4];
  E.act(g, 'p0', { type: 'score', cat: 'straight' });
  check('score: scratch = 0 and the turn passes', g.players[0].sheet.straight === 0 && g.turn === 1 && g.rolls === 0);
  E.act(g, 'p1', { type: 'roll' }); E.act(g, 'p1', { type: 'score', cat: 'n1' });
  E.act(g, 'p0', { type: 'roll' });
  check('score: a filled box cannot be used again', throws(() => E.act(g, 'p0', { type: 'score', cat: 'straight' })));
  g.dice = [3, 3, 3, 2, 2];
  E.act(g, 'p0', { type: 'score', cat: 'full' });
  check('score: served bonus on the first roll', g.players[0].sheet.full === 35);
}
{ // served Generala wins at once (option); otherwise 50
  const g = game({ served: 'wins' });
  E.act(g, 'p0', { type: 'roll' }); g.dice = [5, 5, 5, 5, 5];
  E.act(g, 'p0', { type: 'score', cat: 'generala' });
  check('served: wins at once', g.phase === 'over' && g.winner === 'p0' && g.results[0].id === 'p0');
  const h = game();
  E.act(h, 'p0', { type: 'roll' }); h.dice = [5, 5, 5, 5, 5];
  E.act(h, 'p0', { type: 'score', cat: 'generala' });
  check('served: off = 50 and play goes on', h.phase === 'play' && h.players[0].sheet.generala === 50);
}
{ // the end: all boxes filled, highest total wins
  const g = game({ sheet: 'yacht' });
  g.players.forEach((p, i) => E.cats(g).forEach(c => { if (!(i === 1 && c.id === 'yacht')) p.sheet[c.id] = i ? 10 : 5; }));
  g.turn = 1; E.act(g, 'p1', { type: 'roll' }); g.dice = [2, 2, 2, 2, 2];
  E.act(g, 'p1', { type: 'score', cat: 'yacht' });
  check('end: game over when every sheet is full', g.phase === 'over' && g.winner === 'p1' && g.results[0].score === 160 && g.results[1].score === 60, g.results);
}
{ // Classic sheet (the default)
  const g = E.newGame(); E.addPlayer(g, 'p0', 'A', 'a', true); E.addPlayer(g, 'p1', 'B', 'b', true); E.start(g, 5); g.turn = 0;
  const s = (cat, d, sheet) => E.scoreFor(g, sheet || {}, cat, d, false);
  check('classic: default sheet, 13 boxes', g.options.sheet === 'classic' && E.cats(g).length === 13);
  check('classic: three / four of a kind = sum of all dice', s('kind3', [3, 3, 3, 1, 2]) === 12 && s('kind4', [3, 3, 3, 1, 2]) === 0 && s('kind4', [6, 6, 6, 6, 2]) === 26);
  check('classic: full house 25, straights 30 / 40', s('fh', [2, 2, 3, 3, 3]) === 25 && s('ss', [1, 3, 4, 5, 6]) === 30 && s('ss', [1, 2, 3, 5, 6]) === 0 && s('ls', [2, 3, 4, 5, 6]) === 40 && s('ls', [1, 2, 3, 4, 6]) === 0);
  check('classic: five of a kind 50, chance = sum', s('five', [4, 4, 4, 4, 4]) === 50 && s('chance', [1, 2, 3, 4, 6]) === 16);
  check('classic: joker — a five of a kind fills full house / straights once that box is filled', s('fh', [5, 5, 5, 5, 5]) === 0 && s('ls', [5, 5, 5, 5, 5], { five: 50 }) === 40 && s('ss', [5, 5, 5, 5, 5], { five: 0 }) === 30);
  const p = g.players[0];
  Object.assign(p.sheet, { n1: 3, n2: 6, n3: 9, n4: 12, n5: 15, n6: 18 });
  check('classic: upper bonus 35 at 63', E.total(g, p) === 63 + 35 && E.upper(p) === 63);
  p.sheet.n6 = 12;
  check('classic: no bonus below 63', E.total(g, p) === 57);
  p.sheet.five = 50; E.act(g, 'p0', { type: 'roll' }); g.dice = [2, 2, 2, 2, 2];
  E.act(g, 'p0', { type: 'score', cat: 'chance' });
  check('classic: an extra five of a kind adds a 100 bonus', p.extra === 1 && p.sheet.chance === 10 && E.total(g, p) === 57 + 50 + 10 + 100, E.total(g, p));
}
T.done();
