// Game records (node side): load a game's engine + bot, replay a record, simulate bot games as records,
// and check a record's shape (used by server/server.js before saving one).
//
// A record (written by the host's browser, shared/net.js):
//   { format: 1, game, id, seed, options, room, sandbox, transport, startedAt, endedAt,
//     lobby:   [{ id, name, bot }]          players in lobby order (what start() shuffles),
//     players: [{ id, name, seat, bot }]    after start() (seat = turn order),
//     actions: [{ t, p, a }]                every successful Engine.act: ms since start, player id, action,
//     results, winner }
// Replaying = newGame(options) + addPlayer(lobby…) + start(seed) + act(each action): identical game.
'use strict';
const path = require('path');
const ROOT = path.join(__dirname, '..');
const FORMAT = 1;

const LOADERS = {
  amberline: () => { const E = require(path.join(ROOT, 'src/engine.js')), MAP = require(path.join(ROOT, 'src/map.json')); E.setMap(MAP);
    const B = require(path.join(ROOT, 'src/bot.js'));
    return { E, MAP, actors: B.actors, next: (g, pid) => B.next(g, pid, MAP) }; },
  driftholm: () => { const E = require(path.join(ROOT, 'driftholm/src/engine.js')), B = require(path.join(ROOT, 'driftholm/src/bot.js'));
    return { E, actors: g => [B.actor(g)].filter(Boolean), next: B.next }; },
  echoisle: () => { const E = require(path.join(ROOT, 'echoisle/src/engine.js')), B = require(path.join(ROOT, 'echoisle/src/bot.js'));
    return { E, actors: B.actors, next: B.next }; },
};
// games under games/<id>/ (built on shared/core.js) all have the same shape: engine.actors(g), bot.next(g, pid)
const { games: GAME_LIST } = require('./games.js');
GAME_LIST.filter(g => g.folder.startsWith('games/')).forEach(gm => {
  LOADERS[gm.id] = () => { const E = require(path.join(ROOT, gm.folder, 'src/engine.js')), B = require(path.join(ROOT, gm.folder, 'src/bot.js'));
    return { E, actors: E.actors, next: B.next }; };
});
const cache = {};
function game(id) { if (!LOADERS[id]) throw new Error('Unknown game ' + id); return cache[id] = cache[id] || LOADERS[id](); }

// replay a record; onStep(g, x, i) is called before each action (x = {t, p, a}) so tools can look at the state
function replay(rec, onStep, onAfter) {
  const { E } = game(rec.game);
  const g = E.newGame(rec.options || undefined);
  rec.lobby.forEach(p => E.addPlayer(g, p.id, p.name, p.id, p.bot));
  E.start(g, rec.seed);
  rec.actions.forEach((x, i) => { if (onStep) onStep(g, x, i); E.act(g, x.p, x.a); if (onAfter) onAfter(g, x, i); });
  return g;
}
const winnerOf = g => g.winner || (g.results && g.results[0] && g.results[0].id) || null;

// play one bot game and return its record (every player a bot)
function simulate(gameId, n, opts) {
  opts = opts || {};
  const G = game(gameId), E = G.E;
  const g = E.newGame(opts.options);
  const lobby = [];
  for (let i = 0; i < n; i++) { const p = { id: 'p' + i, name: 'Bot ' + (i + 1), bot: true }; lobby.push(p); E.addPlayer(g, p.id, p.name, p.id, true); }
  const seed = opts.seed !== undefined ? opts.seed : Math.floor(Math.random() * 4294967296);
  E.start(g, seed);
  const rec = { format: FORMAT, game: gameId, id: 'sim-' + seed.toString(36), seed: g.seed, options: g.options || null, sandbox: true, transport: 'sim',
    startedAt: new Date(0).toISOString(), lobby, players: g.players.map((p, i) => ({ id: p.id, name: p.name, seat: i, bot: true })), actions: [] };
  let steps = 0;
  while (g.phase !== 'over' && steps++ < (opts.maxSteps || 40000)) {
    const pid = G.actors(g)[0]; if (!pid) break;
    const a = G.next(g, pid); if (!a) break;
    try { E.act(g, pid, a); } catch (e) { if (opts.strict) throw e; break; }
    rec.actions.push({ t: steps * 1000, p: pid, a: JSON.parse(JSON.stringify(a)) });
  }
  rec.endedAt = new Date(steps * 1000).toISOString();
  rec.results = g.results || null; rec.winner = winnerOf(g);
  return { rec, g };
}

// shape check for records arriving at the server: returns an error string, or null if it looks fine
function checkRecord(r, gameIds) {
  const str = (x, max) => typeof x === 'string' && x.length > 0 && x.length <= max;
  if (!r || typeof r !== 'object' || Array.isArray(r)) return 'not an object';
  if (r.format !== FORMAT) return 'unknown format';
  if (!gameIds.includes(r.game)) return 'unknown game';
  if (!/^[A-Za-z0-9_-]{4,64}$/.test(r.id || '')) return 'bad id';
  if (!Number.isInteger(r.seed) || r.seed < 0 || r.seed >= 4294967296) return 'bad seed';
  if (isNaN(Date.parse(r.startedAt)) || isNaN(Date.parse(r.endedAt))) return 'bad dates';
  const pl = x => Array.isArray(x) && x.length >= 1 && x.length <= 8 && x.every(p => p && str(p.id, 40) && str(p.name, 32) && typeof p.bot === 'boolean');
  if (!pl(r.lobby) || !pl(r.players)) return 'bad players';
  if (!r.players.every(p => Number.isInteger(p.seat) && p.seat >= 0 && p.seat < r.players.length)) return 'bad seats';
  const ids = new Set(r.players.map(p => p.id));
  if (!Array.isArray(r.actions) || r.actions.length > 50000) return 'bad actions';
  if (!r.actions.every(x => x && typeof x.t === 'number' && ids.has(x.p) && x.a && typeof x.a === 'object' && str(x.a.type, 32))) return 'bad action entry';
  if (!r.results || typeof r.results !== 'object') return 'no results';
  return null;
}
module.exports = { FORMAT, game, replay, simulate, checkRecord, winnerOf, GAMES: Object.keys(LOADERS) };
