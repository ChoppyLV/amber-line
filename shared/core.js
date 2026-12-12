// Shared engine core for the games under games/ (node + browser; pure, no DOM).
// Seeded randomness, the lobby (players, bots, options), logging and rematch, so every engine works the same way:
//   newGame(options) → g, addPlayer(g, id, name, token, bot), start(g, seed), act(g, pid, a), view(g, pid), actors(g)
// g.seed / g.rng: every random choice comes from g.rng, so seed + actions replays a game exactly (shared/records.js).
const Core = (function () {
  'use strict';
  // ---- seeded randomness (mulberry32; state lives in g.rng so it survives autosave) ----
  function rnd(g) { g.rng = (g.rng + 0x6D2B79F5) >>> 0; let t = g.rng; t = Math.imul(t ^ t >>> 15, t | 1); t ^= t + Math.imul(t ^ t >>> 7, t | 61); return ((t ^ t >>> 14) >>> 0) / 4294967296; }
  function seedGame(g, seed) { g.seed = (seed === undefined || seed === null ? Math.floor(Math.random() * 4294967296) : seed) >>> 0; g.rng = g.seed; }
  const randInt = (g, n) => Math.floor(rnd(g) * n);
  function shuffle(g, a) { for (let i = a.length - 1; i > 0; i--) { const j = randInt(g, i + 1); [a[i], a[j]] = [a[j], a[i]]; } return a; }

  // ---- options: a schema per game: [{ key, label, values: [[value, label, help]], def }] ----
  function defaults(schema) { const o = {}; (schema || []).forEach(s => o[s.key] = s.def !== undefined ? s.def : s.values[0][0]); return o; }

  function base(schema, options, extra) {
    return Object.assign({ phase: 'lobby', players: [], seq: 0, log: [], options: Object.assign(defaults(schema), options || {}), winner: null, results: null }, extra || {});
  }
  function log(g, msg) { g.log.push(msg); if (g.log.length > 200) g.log.shift(); }
  function player(g, pid) { const p = g.players.find(p => p.id === pid); if (!p) throw new Error('Unknown player'); return p; }
  function addPlayer(g, id, name, token, bot, max, extra) {
    if (g.phase !== 'lobby') throw new Error('Game already started');
    if (g.players.length >= max) throw new Error(`Game is full (${max} players)`);
    g.players.push(Object.assign({ id, name: String(name || 'Player').slice(0, 16), token, bot: !!bot, online: true }, extra ? extra() : {}));
  }
  const BOT_NAMES = ['Bot Ada', 'Bot Ivo', 'Bot Uma', 'Bot Rem', 'Bot Ola', 'Bot Kai', 'Bot Eli', 'Bot Mia'];
  // lobby actions (host = first player): setOption, addBot, removeBot. Returns true if it handled the action.
  // levels (optional, games with bot difficulty): { ids: [...], def } — addBot {level} stores p.level (else def).
  function lobbyAct(g, pid, a, schema, max, addPlayerFn, levels) {
    if (g.phase !== 'lobby') return false;
    if (g.players[0].id !== pid) throw new Error('Only the host can change the game');
    if (a.type === 'setOption') {
      const s = (schema || []).find(s => s.key === a.key);
      if (!s || !s.values.some(v => v[0] === a.value)) throw new Error('Unknown option');
      g.options[a.key] = a.value;
    } else if (a.type === 'addBot') {
      if (g.players.length >= max) throw new Error(`Game is full (${max} players)`);
      let k = 1; while (g.players.some(q => q.id === 'bot' + k)) k++;
      const nm = BOT_NAMES.find(n => !g.players.some(q => q.name === n)) || 'Bot ' + k;
      addPlayerFn(g, 'bot' + k, nm, null, true);
      if (levels) g.players[g.players.length - 1].level = levels.ids.includes(a.level) ? a.level : levels.def;
    } else if (a.type === 'removeBot') {
      const k = g.players.map(q => q.bot).lastIndexOf(true); if (k < 0) throw new Error('No bots to remove');
      g.players.splice(k, 1);
    } else throw new Error('The game has not started');
    g.seq++;
    return true;
  }
  // after a game: back to the lobby with the same (online) players and options
  function rematch(g, newGameFn, addPlayerFn) {
    if (g.phase !== 'over') throw new Error('Game is not over yet');
    const keep = g.players.filter(p => p.online), options = g.options;
    const fresh = newGameFn(options);
    for (const k in g) delete g[k];
    Object.assign(g, fresh);
    keep.forEach(p => { addPlayerFn(g, p.id, p.name, p.token, p.bot); if (p.level) g.players[g.players.length - 1].level = p.level; });   // bots keep their level
    log(g, 'Rematch! Back in the waiting room.');
  }
  // the public part of a player for views
  const pub = p => Object.assign({ id: p.id, name: p.name, bot: !!p.bot, online: p.online }, p.level ? { level: p.level } : {});
  return { rnd, seedGame, randInt, shuffle, defaults, base, log, player, addPlayer, lobbyAct, rematch, pub, BOT_NAMES };
})();
if (typeof module !== 'undefined') module.exports = Core;
