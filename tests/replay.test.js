// Replay check for every game: seeded engines + the list of actions must reproduce a game exactly.
// Plays bot games as records (shared/records.js), round-trips them through JSON, replays them and compares
// the complete final game state. Run: node tests/replay.test.js (part of npm test)
'use strict';
const R = require('../shared/records.js');
const { games } = require('../shared/games.js');
let fails = 0;
const check = (name, ok, extra) => { if (!ok) { fails++; console.log('FAIL', name, extra === undefined ? '' : extra); } };
const SIZES = { amberline: [2, 3, 4, 5], driftholm: [3, 4], echoisle: [3, 4, 5, 6] };
const ids = games.map(g => g.id);
check('every game in games.json can be replayed', ids.every(id => R.GAMES.includes(id)), ids.filter(id => !R.GAMES.includes(id)));
for (const id of R.GAMES) {
  let n = 0, same = 0;
  for (let k = 0; k < 24; k++) {
    const sz = SIZES[id] || [R.game(id).E.MIN_PLAYERS, R.game(id).E.MAX_PLAYERS], size = sz[k % sz.length];
    const { rec, g } = R.simulate(id, size, { seed: 1000 + k * 7919, strict: true });
    n++;
    check(`${id}: game finished`, g.phase === 'over', g.phase);
    const copy = JSON.parse(JSON.stringify(rec));
    check(`${id}: record passes the server check`, R.checkRecord(copy, ids) === null, R.checkRecord(copy, ids));
    const h = R.replay(copy);
    if (JSON.stringify(h) === JSON.stringify(g)) same++;
    else check(`${id}: replay of game ${k} is identical`, false);
    check(`${id}: replayed results match the record`, JSON.stringify(h.results) === JSON.stringify(rec.results));
  }
  // same seed, same start; different seed, different start
  const { E } = R.game(id);
  const mk = seed => { const g = E.newGame(); for (let i = 0; i < (SIZES[id] || [R.game(id).E.MIN_PLAYERS])[0]; i++) E.addPlayer(g, 'p' + i, 'P' + i, 'p' + i); E.start(g, seed); return JSON.stringify(g); };
  check(`${id}: same seed → same setup`, mk(42) === mk(42));
  check(`${id}: other seed → other setup`, mk(42) !== mk(43));
  console.log(`${id}: ${same}/${n} replays identical`);
}
// the server's shape check rejects nonsense
const good = R.simulate('echoisle', 3, { seed: 7 }).rec;
const bad = (patch) => R.checkRecord(Object.assign(JSON.parse(JSON.stringify(good)), patch), ids);
check('check: unknown game', bad({ game: 'nosuchgame' }) !== null);
check('check: bad seed', bad({ seed: -1 }) !== null && bad({ seed: 1.5 }) !== null);
check('check: action by a stranger', bad({ actions: [{ t: 0, p: 'nobody', a: { type: 'pass' } }] }) !== null);
check('check: bad id', bad({ id: '../../etc' }) !== null);
console.log(fails ? `\n${fails} replay check(s) FAILED` : '\nreplay checks passed');
process.exit(fails ? 1 : 0);
