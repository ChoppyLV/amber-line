// Sea Battle: bot games with invariants + unit tests (fleet rules, firing, extra shot on a hit, sinking marks the
// surroundings, winning, hidden fleets).
'use strict';
const T = require('../../../shared/testkit.js')('seabattle');
const { E, check, throws } = T;

function invariant(g) {
  for (let i = 0; i < 2; i++) {
    const f = g.fleets[i]; if (!f) continue;
    if (f.length !== 10) return 'fleet size';
    for (const s of f) for (const h of s.hits) if (!s.cells.includes(h)) return 'a hit outside the ship';
    const shots = g.shots[1 - i];
    for (const [k, v] of Object.entries(shots)) { const onShip = f.some(s => s.cells.includes(+k)); if ((v === 'miss') === onShip) return 'shot marked wrong at ' + k; }
  }
  return null;
}
function onEnd(g) {
  const w = g.players.findIndex(p => p.id === g.winner);
  if (!g.fleets[1 - w].every(s => s.hits.length === s.cells.length)) return 'loser still has ships afloat';
  return null;
}
T.sims({ n: 300, sizes: [2], invariant, onEnd, replays: 20 });

const FLEET = [{ x: 0, y: 0, len: 4, dir: 'h' }, { x: 0, y: 2, len: 3, dir: 'h' }, { x: 5, y: 2, len: 3, dir: 'h' }, { x: 0, y: 4, len: 2, dir: 'h' }, { x: 3, y: 4, len: 2, dir: 'h' },
  { x: 6, y: 4, len: 2, dir: 'h' }, { x: 0, y: 6, len: 1, dir: 'h' }, { x: 2, y: 6, len: 1, dir: 'h' }, { x: 4, y: 6, len: 1, dir: 'h' }, { x: 9, y: 9, len: 1, dir: 'v' }];
check('fleet: a legal fleet', E.checkFleet(FLEET) === null);
check('fleet: touching at a corner is refused', !!E.checkFleet(FLEET.map((s, k) => k === 9 ? { x: 5, y: 7, len: 1, dir: 'h' } : s)) && /touch/.test(E.checkFleet(FLEET.map((s, k) => k === 9 ? { x: 5, y: 7, len: 1, dir: 'h' } : s))));
check('fleet: wrong ships refused', !!E.checkFleet(FLEET.map((s, k) => k === 9 ? { x: 9, y: 9, len: 2, dir: 'v' } : s)) && !!E.checkFleet(FLEET.slice(1)));
check('fleet: out of the sea refused', !!E.checkFleet(FLEET.map((s, k) => k === 0 ? { x: 8, y: 0, len: 4, dir: 'h' } : s)));
let rnd = 7; const rand = () => (rnd = (rnd * 16807) % 2147483647) / 2147483647;
check('fleet: random fleets are legal', Array.from({ length: 50 }, () => E.checkFleet(E.randomFleet(rand))).every(x => x === null));
{
  const g = E.newGame(); E.addPlayer(g, 'p0', 'A', 'a', true); E.addPlayer(g, 'p1', 'B', 'b', true); E.start(g, 3);
  check('setup: both place at the same time', E.actors(g).length === 2 && g.phase === 'place');
  E.act(g, 'p0', { type: 'place', ships: FLEET }); E.act(g, 'p1', { type: 'place', ships: FLEET });
  check('setup: then play', g.phase === 'play');
  const s = g.turn, sid = g.players[s].id, oid = g.players[1 - s].id;
  check('view: the enemy fleet is hidden', E.view(g, sid).players[1 - s].fleet.length === 0 && E.view(g, sid).players[s].fleet.length === 10);
  E.act(g, sid, { type: 'shoot', at: 0 });
  check('hit: fire again', g.turn === s && g.shots[s][0] === 'hit');
  check('shot: the same square twice is refused', throws(() => E.act(g, sid, { type: 'shoot', at: 0 })));
  E.act(g, sid, { type: 'shoot', at: 99 });   // the 1-decker at J10
  check('sunk: surroundings marked', g.shots[s][99] === 'sunk' && g.shots[s][98] === 'miss' && g.shots[s][88] === 'miss' && g.shots[s][89] === 'miss');
  check('view: a sunk ship is revealed', E.view(g, sid).players[1 - s].fleet.length === 1);
  E.act(g, sid, { type: 'shoot', at: 55 });
  check('miss: the turn passes', g.turn === 1 - s && g.shots[s][55] === 'miss');
  check('turn: only the shooter', throws(() => E.act(g, sid, { type: 'shoot', at: 1 })));
  // the first player sinks everything
  E.act(g, oid, { type: 'shoot', at: 55 });
  const targets = [].concat(...FLEET.map(E.shipCells)).filter(i => !g.shots[s][i]);
  targets.forEach(i => { if (g.phase === 'play') E.act(g, sid, { type: 'shoot', at: i }); });
  check('end: whole fleet sunk → win', g.phase === 'over' && g.winner === sid);
}
T.done();
