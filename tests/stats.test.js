// Player stats and ratings (server/stats.js): Elo maths, names and aliases, which records count, the cache picking up
// new and existing records, corrupt and missing files, and the pages. The HTTP side is in tests/server.test.js.
// Run: node tests/stats.test.js   (part of `npm test`)
'use strict';
const fs = require('fs');
const os = require('os');
const path = require('path');
const S = require('../server/stats.js');
const RECORDS = require('../shared/records.js');

let fails = 0;
const check = (name, ok, extra) => { if (!ok) { fails++; console.log('FAIL', name, extra === undefined ? '' : extra); } else console.log('ok  ', name); };
const near = (a, b, eps) => Math.abs(a - b) < (eps || 1e-9);
const sum = a => a.reduce((x, y) => x + y, 0);

// ---- Elo ----
{
  const d = S.eloChanges([1000, 1000], [1, 2]);
  check('elo: 2 players, equal ratings: winner +16, loser −16', near(d[0], 16) && near(d[1], -16), d);
  const u = S.eloChanges([1200, 1000], [2, 1]);
  check('elo: an upset moves more than 16', u[1] > 16 && near(sum(u), 0), u);
  const dr = S.eloChanges([1000, 1000], [1, 1]);
  check('elo: a draw between equals changes nothing', near(dr[0], 0) && near(dr[1], 0), dr);
  const m = S.eloChanges([1000, 1100, 900, 1000, 1050], [1, 2, 3, 3, 5]);
  check('elo: 5 players, changes sum to 0', near(sum(m), 0), sum(m));
  const five = S.eloChanges([1000, 1000, 1000, 1000, 1000], [1, 2, 3, 4, 5]);
  check('elo: 5 players, the winner of equals moves like a 2-player win (scaled by 1/(N−1))', near(five[0], 16) && near(five[4], -16) && near(five[2], 0), five);
  const team = S.eloChanges([1000, 1000, 1000, 1000], [1, 1, 3, 3]);
  check('elo: team game (shared places) is symmetric', near(team[0], team[1]) && near(team[2], team[3]) && near(sum(team), 0), team);
  for (let t = 0; t < 200; t++) {
    const n = 2 + (t % 5), r = Array.from({ length: n }, (_, i) => 800 + ((t * 37 + i * 91) % 600)), p = Array.from({ length: n }, (_, i) => 1 + ((t + i * 3) % n));
    if (!near(sum(S.eloChanges(r, p)), 0, 1e-6)) { check('elo: random games sum to 0', false, { r, p }); break; }
    if (t === 199) check('elo: 200 random games all sum to 0', true);
  }
}

// ---- names + aliases ----
{
  check('names: case, spaces and diacritics ignored', S.normName('  Pāvels ') === 'pavels' && S.normName('PAVELS') === 'pavels' && S.normName('Jānis  Bērziņš') === 'janis berzins');
  const A = S.parseAliases(JSON.stringify({ Choppy: 'Pāvels', 'CHOP': 'choppy', ' ': 'x' }));
  check('aliases: an alias maps to the real name', S.resolve('choppy', A).key === 'pavels' && S.resolve('CHOPPY', A).display === 'Pāvels');
  check('aliases: chains are followed', S.resolve('chop', A).key === 'pavels');
  check('aliases: other names untouched', S.resolve('Anna', A).key === 'anna' && S.resolve('Anna', A).display === null);
  check('aliases: bad JSON is ignored', S.parseAliases('{nope').size === 0 && S.parseAliases('').size === 0 && S.parseAliases('[1,2]').size === 0);
}

// ---- records ----
const DIR = fs.mkdtempSync(path.join(os.tmpdir(), 'stats-'));
let n = 0;
// a finished game on the server; humans = names, bots = how many bots; seats in that order
function game(id, names, opts) {
  opts = opts || {};
  const bots = opts.bots || 0, total = names.length + bots;
  const { rec } = RECORDS.simulate(id, total, { seed: opts.seed !== undefined ? opts.seed : 100 + n });
  const label = {}; rec.lobby.forEach((p, i) => { label[p.id] = i < names.length ? names[i] : 'Bot ' + (i - names.length + 1); });
  const fix = p => { const i = rec.lobby.findIndex(q => q.id === p.id); p.name = label[p.id]; p.bot = i >= names.length; };
  rec.lobby.forEach(fix); rec.players.forEach(fix);
  (rec.results || []).forEach(r => { r.name = label[r.id]; });
  rec.transport = 'ws'; rec.sandbox = false; rec.id = 'T' + (n++) + '-' + id;
  rec.endedAt = new Date(Date.UTC(2026, 11, 1, 18, 0, n)).toISOString();
  if (opts.edit) opts.edit(rec);
  return rec;
}
const save = (rec, name) => { const f = path.join(DIR, name || (rec.id + '.json')); fs.writeFileSync(f, typeof rec === 'string' ? rec : JSON.stringify(rec)); return f; };
// order the places: winner first (fourinarow: 2 players)
const winFirst = (rec, who) => { const r = rec.results, w = r.find(x => x.name === who), l = r.find(x => x.name !== who);
  rec.results = [Object.assign(w, { place: 1 }), Object.assign(l, { place: 2 })]; rec.winner = w.id; return rec; };

{
  S._reset();
  const empty = S.getStats(path.join(DIR, 'missing-folder'), '');
  check('empty: no records folder = no games', empty.total === 0 && empty.players.size === 0);
  check('empty: index page renders', /No games yet/.test(S.renderIndex(empty)));
  check('empty: unknown player = null', S.renderPlayer(empty, 'anyone', '') === null && /Unknown player/.test(S.renderMissing('<x>')) && !/<x>/.test(S.renderMissing('<x>')));
  check('empty: empty folder = no games', S.getStats(DIR, '').total === 0);
}

{
  // backfill: records already on disk when the stats are first asked for
  save(winFirst(game('fourinarow', ['Anna', 'Pāvels']), 'Anna'));
  save(winFirst(game('fourinarow', ['anna ', 'Choppy']), 'anna '));
  let st = S.getStats(DIR, '');
  check('backfill: existing records counted', st.total === 2 && st.ratedGames === 2, st.total);
  const anna = st.players.get('anna');
  check('names: "Anna" and "anna " are one player', anna && anna.games.get('fourinarow').games === 2 && anna.games.get('fourinarow').wins === 2);
  check('ratings: first win from 1000 is +16', st.byRecord.get('T0-fourinarow').changes && Object.values(st.byRecord.get('T0-fourinarow').changes).map(c => c.after - c.before).sort().join() === '-16,16');
  check('names: Choppy is someone else without an alias', st.players.has('choppy'));
  // aliases are applied on the next request
  const ali = JSON.stringify({ Choppy: 'Pāvels' });
  st = S.getStats(DIR, ali);
  check('aliases: Choppy counts for Pāvels', !st.players.has('choppy') && st.players.get('pavels').games.get('fourinarow').games === 2 && st.players.get('pavels').name === 'Pāvels');
  check('cache: same folder + aliases = same object', S.getStats(DIR, ali) === st);

  // games with bots: personal stats yes, ratings no
  const before = st.players.get('anna').games.get('fourinarow').rating;
  save(winFirst(game('fourinarow', ['Anna'], { bots: 1 }), 'Anna'));
  st = S.getStats(DIR, ali);
  const a = st.players.get('anna').games.get('fourinarow');
  check('cache: a new record is picked up', st.total === 3);
  check('bots: a bot game counts as a game and a win', a.games === 3 && a.wins === 3);
  check('bots: a bot game does not change the rating', a.rating === before && a.rated === 2, a);
  check('bots: bots are never ranked', ![...st.players.keys()].some(k => /^bot/.test(k)));
  const botRec = [...st.byRecord.values()].find(x => x.reason === 'bots');
  check('bots: the record says why it is unrated', botRec && !botRec.rated);

  // not counted at all: unfinished, sandbox, another transport, bots only, unknown game, corrupt files
  save(game('fourinarow', ['Anna', 'Pāvels'], { edit: r => { delete r.results; delete r.endedAt; } }));
  save(game('fourinarow', ['Anna', 'Pāvels'], { edit: r => { r.results = []; } }));
  save(game('fourinarow', ['Anna', 'Pāvels'], { edit: r => { r.sandbox = true; } }));
  save(game('fourinarow', ['Anna', 'Pāvels'], { edit: r => { r.transport = 'peer'; } }));
  save(game('fourinarow', [], { bots: 2 }));
  save(game('fourinarow', ['Anna', 'Pāvels'], { edit: r => { r.game = 'nosuchgame'; } }));
  save('{"format":1,"game":"fourin', 'corrupt-1.json');
  save('', 'corrupt-2.json');
  save('null', 'corrupt-3.json');
  save(JSON.stringify({ game: 'fourinarow', transport: 'ws', endedAt: 'x', results: 'oops', players: 5 }), 'corrupt-4.json');
  let threw = null; try { st = S.getStats(DIR, ali); } catch (e) { threw = e; }
  check('corrupt: bad files are skipped without crashing', !threw, threw);
  check('skipped: unfinished, sandbox, peer, bot-only, unknown and corrupt games not counted', st.total === 3, st.skipped);
  check('skipped: reasons tallied', st.skipped.unfinished >= 2 && st.skipped['not on the server'] === 2 && st.skipped['bots only'] === 1 && st.skipped.corrupt >= 2, st.skipped);
  check('pages: index renders with skipped files around', /Four in a Row/.test(S.renderIndex(st)));
}

{
  // leaderboard: 5 rated games to be ranked; multiplayer games; game extras
  for (let i = 0; i < 3; i++) save(winFirst(game('fourinarow', ['Anna', 'Pāvels']), i === 2 ? 'Pāvels' : 'Anna'));
  let st = S.getStats(DIR, JSON.stringify({ Choppy: 'Pāvels' }));
  const b = st.boards.fourinarow;
  check('leaderboard: 5 rated games = ranked', b.ranked.length === 2 && b.ranked[0].name === 'Anna', b.ranked.map(r => [r.name, r.s.rated]));
  check('leaderboard: rating sum stays 2000', b.ranked[0].s.rating + b.ranked[1].s.rating === 2000 || Math.abs(b.ranked[0].s.rating + b.ranked[1].s.rating - 2000) <= 1);
  check('leaderboard: trend over the last games', b.ranked[0].s.trend.length === 5 && typeof b.ranked[0].s.trendChange === 'number');
  check('stats: win rate, average place', near(b.ranked[0].s.winRate, 5 / 6) && b.ranked[0].s.avgPlace > 1);

  save(game('amberline', ['Anna', 'Pāvels', 'Ilze']));
  save(game('durak', ['Anna', 'Pāvels', 'Ilze'], { seed: 7 }));
  save(game('holdem', ['Anna', 'Pāvels', 'Ilze']));
  save(game('hearts', ['Anna', 'Pāvels', 'Ilze', 'Juris']));
  st = S.getStats(DIR, JSON.stringify({ Choppy: 'Pāvels' }));
  const am = st.players.get('anna').games.get('amberline');
  check('amberline: tickets counted for the completion %', am && am.extras.tickets > 0 && am.extras.ticketsDone <= am.extras.tickets, am && am.extras);
  const dk = ['anna', 'pavels', 'ilze'].map(k => st.players.get(k).games.get('durak').extras.durak || 0);
  check('durak: the durak is counted once', sum(dk) === 1, dk);
  const pots = ['anna', 'pavels', 'ilze'].map(k => st.players.get(k).games.get('holdem').extras.pot || 0);
  check('holdem: biggest pot won (from a replay)', Math.max(...pots) > 0, pots);
  const hz = st.boards.hearts.provisional;
  check('hearts: lowest score is the best score', hz.every(r => r.s.best === r.s.avgScore));
  const rated = st.byRecord.get([...st.byRecord.keys()].find(k => /amberline/.test(k)));
  check('multiplayer: 3-player game is rated and sums to ~0', rated.rated && Math.abs(sum(Object.values(rated.changes).map(c => c.after - c.before))) <= 1, rated);
  check('overview: wins across games', st.overall[0].wins >= st.overall[st.overall.length - 1].wins && st.overall.some(p => p.name === 'Juris'));

  const idx = S.renderIndex(st);
  check('pages: index has the leaderboards and the overview', /id="all"/.test(idx) && /id="fourinarow"/.test(idx) && /id="amberline"/.test(idx) && /Provisional/.test(idx) && /Recent games/.test(idx));
  const pp = S.renderPlayer(st, 'CHOPPY', JSON.stringify({ Choppy: 'Pāvels' }));
  check('pages: player profile by an alias', pp && /<h1>Pāvels<\/h1>/.test(pp) && /Four in a Row/.test(pp) && /Durak/.test(pp));
  check('pages: player profile ignores case + diacritics', S.renderPlayer(st, 'pavels', '') !== null);
  const J = S.toJSON(st);
  check('json: leaderboards', J.games.fourinarow.ranked.length === 2 && J.total === st.total);

  // names are escaped
  save(winFirst(game('fourinarow', ['<script>x</script>', 'Anna']), 'Anna'));
  st = S.getStats(DIR, '');
  check('pages: names are escaped', !/<script>x/.test(S.renderIndex(st)) && /&lt;script&gt;x/.test(S.renderIndex(st)));
  // a file removed from the folder drops out
  const f = save(winFirst(game('fourinarow', ['Zed', 'Anna']), 'Zed'));
  check('cache: added', S.getStats(DIR, '').players.has('zed'));
  fs.unlinkSync(f);
  check('cache: removed', !S.getStats(DIR, '').players.has('zed'));
}

fs.rmSync(DIR, { recursive: true, force: true });
console.log(fails ? `\n${fails} stats check(s) FAILED` : '\nall stats checks passed');
process.exit(fails ? 1 : 0);
