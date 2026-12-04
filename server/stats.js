// Player statistics and Elo ratings, computed from the game records in server/records/ (see server/server.js).
// No logins: a player is their name, normalised (case, spaces and diacritics ignored), after the admin aliases in
// server/aliases.json ({"Choppy": "Pāvels"}: games played as Choppy count for Pāvels). Bots are never ranked.
//
// What counts: finished games (they have results) played on the self-hosted server (transport ws, not the sandbox).
// Every counted game adds to each human's personal stats (games, wins, places, scores). Only games with 2+ humans
// and no bots change ratings: Elo per game, start 1000, K=32, a multiplayer game scored as pairwise results from the
// final places, each pair weighted 1/(N-1) so a 5-player game moves a rating about as much as a 2-player one.
//
// Everything is computed from the records when asked, and cached until the records folder or the aliases change, so
// existing records are picked up ("backfilled") automatically and a new record is in the next page view.
'use strict';
const fs = require('fs');
const path = require('path');
const { games } = require('../shared/games.js');
const { replay } = require('../shared/records.js');

const START = 1000, K = 32, MIN_RATED = 5, TREND = 10;
const TITLES = Object.fromEntries(games.map(g => [g.id, g.title]));
const ORDER = games.map(g => g.id);
const LOWER_BETTER = new Set(['hearts', 'crazyeights']);   // penalty points: the lowest score is the best
const NO_SCORE = new Set(['durak', 'liarsdice', 'holdem']);  // the "score" is only a marker (−1 = durak, all the chips…): no score stats

// ---- names ----
const normName = s => String(s == null ? '' : s).normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/\s+/g, ' ').trim().toLowerCase();
// aliases.json: { "name as typed": "real name" } -> Map(normalised -> { key, display })
function parseAliases(text) {
  const map = new Map(); if (!text) return map;
  let raw; try { raw = JSON.parse(text); } catch (e) { console.warn('aliases.json is not valid JSON, ignoring it:', e.message); return map; }
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return map;
  for (const [from, to] of Object.entries(raw)) if (typeof to === 'string' && normName(from) && normName(to)) map.set(normName(from), String(to).trim());
  return map;
}
// the player key and alias display name for a name as typed (aliases may chain: a -> b -> c)
function resolve(name, aliases) {
  let key = normName(name), display = null;
  for (let hops = 0; hops < 5 && aliases.has(key); hops++) { display = aliases.get(key); const next = normName(display); if (next === key) break; key = next; }
  return { key, display };
}

// ---- Elo ----
// ratings: [r...], places: [place...] (1 = best, equal places = a draw between them). Returns the changes (sum 0).
function eloChanges(ratings, places, k) {
  k = k || K; const n = ratings.length, d = new Array(n).fill(0);
  if (n < 2) return d;
  for (let i = 0; i < n; i++) for (let j = i + 1; j < n; j++) {
    const e = 1 / (1 + Math.pow(10, (ratings[j] - ratings[i]) / 400));
    const s = places[i] < places[j] ? 1 : places[i] > places[j] ? 0 : 0.5;
    const x = k * (s - e) / (n - 1);
    d[i] += x; d[j] -= x;
  }
  return d;
}

// ---- reading records ----
const scoreOf = r => r.total !== undefined ? r.total : r.vp !== undefined ? r.vp : r.score;
// why a record does not count (null = it counts)
function skipReason(rec) {
  if (!rec || typeof rec !== 'object') return 'corrupt';
  if (!TITLES[rec.game]) return 'unknown game';
  if (rec.sandbox || rec.transport !== 'ws') return 'not on the server';
  if (!rec.endedAt || !Array.isArray(rec.results) || !rec.results.length || !Array.isArray(rec.players) || !rec.players.length) return 'unfinished';
  return null;
}
// one counted game: [{ pid, name, bot, place, score, extra }] in seat order
function entries(rec) {
  const n = rec.results.length, out = [];
  for (const p of rec.players) {
    const i = rec.results.findIndex(r => r && r.id === p.id);
    const r = i >= 0 ? rec.results[i] : null;
    const place = r && typeof r.place === 'number' ? r.place : i >= 0 ? i + 1 : n + 1;   // results are sorted best first
    const sc = r ? scoreOf(r) : undefined;
    out.push({ pid: p.id, name: p.name, bot: !!p.bot, place, score: typeof sc === 'number' && isFinite(sc) ? sc : null, r });
  }
  // a game where everyone shares first place (a draw) has no winner
  const draw = out.length > 1 && out.every(e => e.place === 1);
  out.forEach(e => { e.win = e.place === 1 && !draw; });
  return out;
}
// game-specific extras for one player in one game
function extrasOf(rec, e, pots) {
  const x = {}, r = e.r || {};
  if (rec.game === 'amberline') {
    const t = Array.isArray(r.tickets) ? r.tickets : [];
    x.tickets = t.length; x.ticketsDone = t.filter(q => q && q.ok).length; x.longest = r.bonus > 0 ? 1 : 0;
  } else if (rec.game === 'durak') {
    x.durak = /^durak/.test(r.detail || '') ? 1 : 0;
  } else if (rec.game === 'holdem') {
    x.pot = pots ? pots[e.pid] || 0 : 0;
  }
  return x;
}
// Hold'em: the biggest pot each player won, by replaying the game (the results only have the final chips)
function holdemPots(rec) {
  const best = {}; let last = null;
  replay(rec, null, g => {
    if (!g.last || g.last === last) return; last = g.last;
    for (const pot of g.last.pots || []) for (const w of pot.winners || []) { const a = Math.floor(pot.amount / pot.winners.length); if (a > (best[w] || 0)) best[w] = a; }
  });
  return best;
}

// ---- the cache ----
// files: name -> { sig, rec|null, pots } (records never change; a file with a new mtime/size is read again)
const fileCache = new Map();
let statsCache = null;   // { sig, stats }

function readRecords(dir) {
  let names = [];
  try { names = fs.readdirSync(dir).filter(n => n.endsWith('.json')).sort(); } catch (e) { names = []; }   // no folder yet = no games
  const list = [], seen = new Set();
  for (const name of names) {
    let st; try { st = fs.statSync(path.join(dir, name)); } catch (e) { continue; }
    if (!st.isFile()) continue;
    const sig = st.mtimeMs + ':' + st.size; seen.add(name);
    let c = fileCache.get(name);
    if (!c || c.sig !== sig) {
      let rec = null;
      try { rec = JSON.parse(fs.readFileSync(path.join(dir, name), 'utf8')); } catch (e) { console.warn('stats: skipping unreadable record', name, '-', e.message); }
      c = { sig, rec, pots: undefined }; fileCache.set(name, c);
    }
    list.push({ name, sig, c });
  }
  for (const k of fileCache.keys()) if (!seen.has(k)) fileCache.delete(k);
  return list;
}

// all the numbers. dir = the records folder, aliasText = the contents of aliases.json (or '')
function getStats(dir, aliasText) {
  const files = readRecords(dir);
  const sig = files.map(f => f.name + '@' + f.sig).join('|') + '#' + (aliasText || '');
  if (statsCache && statsCache.sig === sig) return statsCache.stats;
  const stats = compute(files, parseAliases(aliasText));
  statsCache = { sig, stats };
  return stats;
}

function compute(files, aliases) {
  const counted = [];
  const skipped = {};
  for (const f of files) {
    const rec = f.c.rec, why = skipReason(rec);
    if (why) { skipped[why] = (skipped[why] || 0) + 1; continue; }
    let es; try { es = entries(rec); } catch (e) { skipped.corrupt = (skipped.corrupt || 0) + 1; continue; }
    if (!es.some(e => !e.bot)) { skipped['bots only'] = (skipped['bots only'] || 0) + 1; continue; }
    if (rec.game === 'holdem' && f.c.pots === undefined) { try { f.c.pots = holdemPots(rec); } catch (e) { f.c.pots = null; } }
    counted.push({ file: f.name, rec, es, pots: f.c.pots });
  }
  counted.sort((a, b) => String(a.rec.endedAt).localeCompare(String(b.rec.endedAt)) || a.file.localeCompare(b.file));

  const players = new Map();          // key -> { key, name, nameAt, games: Map(gameId -> per-game stats), history: [] }
  const ratings = {};                 // gameId -> Map(key -> rating)
  const byRecord = new Map();         // record id -> { rated, changes: { pid: { name, before, after } } }
  const recent = [];
  let ratedGames = 0;
  const player = (e, at) => {
    const { key, display } = resolve(e.name, aliases);
    let p = players.get(key);
    if (!p) { p = { key, name: e.name, nameAt: '', alias: false, games: new Map(), history: [] }; players.set(key, p); }
    if (display) { p.name = display; p.alias = true; }
    else if (!p.alias && at >= p.nameAt) { p.name = String(e.name).trim(); p.nameAt = at; }   // the latest spelling
    return p;
  };
  const perGame = (p, id) => {
    let s = p.games.get(id);
    if (!s) { s = { game: id, games: 0, wins: 0, placeSum: 0, scores: [], rating: null, rated: 0, trend: [], extras: {} }; p.games.set(id, s); }
    return s;
  };

  for (const g of counted) {
    const { rec, es } = g, id = rec.game, at = String(rec.endedAt);
    // humans, one entry per person (the same person twice in one game, through aliases, counts once and isn't rated)
    const humans = [], keys = new Set(); let dup = false;
    for (const e of es) { if (e.bot) continue; const p = player(e, at); if (keys.has(p.key)) { dup = true; continue; } keys.add(p.key); humans.push({ e, p }); }
    const bots = es.some(e => e.bot);
    const rated = humans.length >= 2 && !bots && !dup;
    const changes = {};
    if (rated) {
      const R = ratings[id] = ratings[id] || new Map();
      const before = humans.map(h => R.has(h.p.key) ? R.get(h.p.key) : START);
      const d = eloChanges(before, humans.map(h => h.e.place));
      humans.forEach((h, i) => { const after = before[i] + d[i]; R.set(h.p.key, after); changes[h.e.pid] = { name: h.p.name, key: h.p.key, before: Math.round(before[i]), after: Math.round(after) }; });
      ratedGames++;
    }
    byRecord.set(rec.id, { rated, reason: rated ? null : bots ? 'bots' : dup ? 'duplicate names' : 'one human', changes });
    for (const { e, p } of humans) {
      const s = perGame(p, id);
      s.games++; if (e.win) s.wins++; s.placeSum += e.place;
      if (e.score !== null && !NO_SCORE.has(id)) s.scores.push(e.score);
      const x = extrasOf(rec, e, g.pots);
      for (const [k, v] of Object.entries(x)) s.extras[k] = k === 'pot' ? Math.max(s.extras[k] || 0, v) : (s.extras[k] || 0) + v;
      const ch = changes[e.pid];
      if (ch) { s.rated++; s.rating = ratings[id].get(p.key); s.trend.push(ch.after); if (s.trend.length > TREND + 1) s.trend.shift(); }
      p.history.push({ game: id, at, place: e.place, of: es.length, win: e.win, score: e.score, change: ch ? ch.after - ch.before : null, rating: ch ? ch.after : null, bots });
    }
    recent.push({ game: id, at, rated, players: es.slice().sort((a, b) => a.place - b.place).map(e => { const p = e.bot ? null : players.get(resolve(e.name, aliases).key); return { p, name: e.name, bot: e.bot, place: e.place, win: e.win }; }) });
  }

  // finish the per-game numbers
  for (const p of players.values()) for (const s of p.games.values()) {
    s.winRate = s.games ? s.wins / s.games : 0;
    s.avgPlace = s.games ? s.placeSum / s.games : null;
    s.best = s.scores.length ? (LOWER_BETTER.has(s.game) ? Math.min(...s.scores) : Math.max(...s.scores)) : null;
    s.avgScore = s.scores.length ? s.scores.reduce((a, b) => a + b, 0) / s.scores.length : null;
    // trend: the rating over the last 10 rated games, and the change across them
    s.trendChange = s.trend.length ? Math.round(s.rating) - (s.rated > TREND ? s.trend[0] : START) : 0;
    s.trend = s.trend.slice(-TREND);
    if (s.rating !== null) s.rating = Math.round(s.rating);
    delete s.scores;
  }
  const boards = {};
  for (const id of ORDER) {
    const rows = [...players.values()].filter(p => p.games.has(id)).map(p => ({ key: p.key, name: p.name, s: p.games.get(id) }));
    if (!rows.length) continue;
    const ranked = rows.filter(r => r.s.rated >= MIN_RATED).sort((a, b) => b.s.rating - a.s.rating || b.s.wins - a.s.wins);
    const provisional = rows.filter(r => r.s.rated < MIN_RATED).sort((a, b) => b.s.games - a.s.games || (b.s.rating || 0) - (a.s.rating || 0));
    boards[id] = { ranked, provisional, games: counted.filter(g => g.rec.game === id).length };
  }
  const overall = [...players.values()].map(p => {
    let gm = 0, w = 0, fav = null;
    for (const s of p.games.values()) { gm += s.games; w += s.wins; if (!fav || s.games > fav.games) fav = s; }
    return { key: p.key, name: p.name, games: gm, wins: w, winRate: gm ? w / gm : 0, favourite: fav && fav.game };
  }).sort((a, b) => b.wins - a.wins || b.games - a.games || a.name.localeCompare(b.name));
  return { players, boards, overall, byRecord, recent: recent.slice(-15).reverse().map(g => ({ ...g, players: g.players.map(x => ({ name: x.p ? x.p.name : x.name, bot: x.bot, place: x.place, win: x.win })) })), total: counted.length, ratedGames, skipped };
}

// rating changes for one saved record (for the results screen), or null if it doesn't count
function changesFor(stats, recId) { return stats.byRecord.get(recId) || null; }

// ---- pages ----
const esc = s => String(s == null ? '' : s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const pct = x => Math.round(x * 100) + '%';
const num = x => x === null || x === undefined ? '—' : Math.round(x * 10) / 10;
const signed = x => (x > 0 ? '+' : x < 0 ? '−' : '±') + Math.abs(x);
const playerUrl = (name, base) => (base || '') + 'player/' + encodeURIComponent(name) + '/';
function spark(trend) {
  if (trend.length < 2) return '';
  const lo = Math.min(...trend), hi = Math.max(...trend), w = 56, h = 16, span = hi - lo || 1;
  const pts = trend.map((v, i) => (i * w / (trend.length - 1)).toFixed(1) + ',' + (h - 1 - (v - lo) * (h - 2) / span).toFixed(1)).join(' ');
  const up = trend[trend.length - 1] >= trend[0];
  return `<svg class="spark" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" aria-hidden="true"><polyline points="${pts}" fill="none" stroke="${up ? '#7fd18b' : '#ef7a6c'}" stroke-width="1.5"/></svg>`;
}
function trendCell(s) {
  if (!s.rated) return '<span class="muted">—</span>';
  const c = s.trendChange;
  return `${spark(s.trend)} <span class="${c > 0 ? 'up' : c < 0 ? 'down' : 'muted'}">${signed(c)}</span>`;
}
function extraCells(id, s, head) {
  if (id === 'amberline') return head ? '<th class="det" title="Tickets completed">Tickets</th><th class="det" title="Longest-route bonuses">Longest</th>'
    : `<td class="det">${s.extras.tickets ? pct(s.extras.ticketsDone / s.extras.tickets) : '—'}</td><td class="det">${s.extras.longest || 0}</td>`;
  if (id === 'durak') return head ? '<th class="det" title="Times left holding the cards">Durak</th>' : `<td class="det">${s.extras.durak || 0}</td>`;
  if (id === 'holdem') return head ? '<th class="det">Biggest pot</th>' : `<td class="det">${s.extras.pot || '—'}</td>`;
  return '';
}
const scoreHead = id => LOWER_BETTER.has(id) ? '<th class="det" title="Lowest is best">Best score</th><th class="det">Avg score</th>' : '<th class="det">Best score</th><th class="det">Avg score</th>';
function boardRows(id, rows, ranked, base) {
  return rows.map((r, i) => { const s = r.s;
    return `<tr>${ranked ? `<td class="rank">${i + 1}</td>` : ''}<td class="name"><a href="${esc(playerUrl(r.name, base))}">${esc(r.name)}</a></td>`
      + `<td class="num"><b>${s.rating !== null ? s.rating : '—'}</b>${ranked ? '' : `<span class="muted small"> · ${s.rated} rated</span>`}</td><td class="trend">${trendCell(s)}</td>`
      + `<td class="num">${s.games}</td><td class="num">${s.wins}</td><td class="num">${pct(s.winRate)}</td><td class="num det">${num(s.avgPlace)}</td>`
      + `<td class="num det">${num(s.best)}</td><td class="num det">${num(s.avgScore)}</td>${extraCells(id, s)}</tr>`; }).join('');
}
function boardTable(id, rows, ranked, base) {
  return `<div class="scroll"><table><thead><tr>${ranked ? '<th>#</th>' : ''}<th>Player</th><th>Rating</th><th title="Over the last ${TREND} rated games">Trend</th><th>Games</th><th>Wins</th><th>Win %</th><th class="det">Avg place</th>${scoreHead(id)}${extraCells(id, null, true)}</tr></thead>`
    + `<tbody>${boardRows(id, rows, ranked, base)}</tbody></table></div>`;
}
const CSS = `*{box-sizing:border-box}
html,body{margin:0;background:#191f24;color:#ecebe6;font:15px/1.45 system-ui,-apple-system,"Segoe UI",Roboto,sans-serif}
main{max-width:980px;margin:0 auto;padding:36px 18px 60px}
a{color:#ffcf73}
h1{font:700 32px Georgia,serif;margin:0 0 4px}
h2{font:700 23px Georgia,serif;margin:34px 0 8px;scroll-margin-top:12px}
h3{font:600 14px system-ui;color:#9fa9b0;margin:14px 0 6px;text-transform:uppercase;letter-spacing:.04em}
p.sub,.muted{color:#9fa9b0}.small{font-size:12px}
.top{display:flex;gap:10px;flex-wrap:wrap;margin:0 0 18px}
.top a.btn{display:inline-block;color:#c9cdd0;text-decoration:none;font:600 13px system-ui;border:1px solid #ffffff33;border-radius:8px;padding:5px 11px}
.jump{display:flex;flex-wrap:wrap;gap:6px;margin:12px 0 4px}
.jump a{font-size:13px;text-decoration:none;background:#262e35;border:1px solid #ffffff1a;border-radius:999px;padding:3px 10px;color:#ecebe6}
.cards{display:grid;grid-template-columns:repeat(auto-fit,minmax(140px,1fr));gap:10px;margin:14px 0}
.card{background:#262e35;border:1px solid #ffffff1a;border-radius:12px;padding:10px 14px}
.card b{display:block;font:700 24px Georgia,serif}
.card span{color:#9fa9b0;font-size:13px}
.scroll{overflow-x:auto;-webkit-overflow-scrolling:touch;border:1px solid #ffffff1a;border-radius:12px;background:#1f262c}
table{border-collapse:collapse;width:100%;font-size:14px}
th,td{padding:7px 10px;text-align:left;white-space:nowrap;border-bottom:1px solid #ffffff12}
th{color:#9fa9b0;font-weight:600;font-size:12.5px;background:#232b31}
tr:last-child td{border-bottom:0}
td.num,th.num{text-align:right}td.rank{color:#9fa9b0;width:1%}
td.name a{color:#ecebe6;text-decoration:none;font-weight:600}td.name a:hover{text-decoration:underline}
.up{color:#7fd18b}.down{color:#ef7a6c}
.spark{vertical-align:middle}
.win{color:#ffcf73;font-weight:700}
.empty{color:#9fa9b0;font-style:italic}
@media (max-width:640px){main{padding:22px 10px 40px}h1{font-size:26px}.det,.spark{display:none}th,td{padding:6px 7px}}`;
const page = (title, body) => `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>${esc(title)}</title><style>${CSS}</style></head><body><main>${body}</main></body></html>`;
const day = at => String(at).slice(0, 10);

function renderIndex(stats) {
  const ids = ORDER.filter(id => stats.boards[id]);
  const none = ORDER.filter(id => !stats.boards[id]).map(id => TITLES[id]);
  let h = `<div class="top"><a class="btn" href="../home/">← Main menu</a></div><h1>Stats &amp; rankings</h1>`
    + `<p class="sub">Finished games on this server. Ratings (Elo, start ${START}) only change in games with 2+ people and no bots; leaderboards list players with ${MIN_RATED}+ rated games.</p>`;
  if (!stats.total) return page('Stats & rankings', h + '<p class="empty">No games yet. Finish a game on this server and it shows up here.</p>');
  h += `<div class="cards"><div class="card"><b>${stats.total}</b><span>games played</span></div><div class="card"><b>${stats.ratedGames}</b><span>rated games</span></div><div class="card"><b>${stats.overall.length}</b><span>players</span></div><div class="card"><b>${ids.length}</b><span>different games</span></div></div>`;
  h += `<nav class="jump"><a href="#all">All games</a>${ids.map(id => `<a href="#${esc(id)}">${esc(TITLES[id])}</a>`).join('')}</nav>`;
  h += `<h2 id="all">All games</h2><div class="scroll"><table><thead><tr><th>#</th><th>Player</th><th>Games</th><th>Wins</th><th>Win %</th><th class="det">Most played</th></tr></thead><tbody>`
    + stats.overall.map((p, i) => `<tr><td class="rank">${i + 1}</td><td class="name"><a href="${esc(playerUrl(p.name))}">${esc(p.name)}</a></td><td class="num">${p.games}</td><td class="num">${p.wins}</td><td class="num">${pct(p.winRate)}</td><td class="det">${esc(TITLES[p.favourite] || '')}</td></tr>`).join('')
    + `</tbody></table></div>`;
  h += `<h3>Recent games</h3><div class="scroll"><table><thead><tr><th>Date</th><th>Game</th><th>Players (by place)</th></tr></thead><tbody>`
    + stats.recent.map(g => `<tr><td class="muted">${day(g.at)}</td><td>${esc(TITLES[g.game])}${g.rated ? '' : ' <span class="muted small">unrated</span>'}</td><td>${g.players.map(p => p.bot ? `<span class="muted">${esc(p.name)}</span>` : `<a class="${p.win ? 'win' : ''}" style="${p.win ? '' : 'color:inherit'}" href="${esc(playerUrl(p.name))}">${esc(p.name)}</a>`).join(', ')}</td></tr>`).join('')
    + `</tbody></table></div>`;
  for (const id of ids) {
    const b = stats.boards[id];
    h += `<h2 id="${esc(id)}">${esc(TITLES[id])} <span class="muted small">${b.games} game${b.games === 1 ? '' : 's'}</span></h2>`;
    h += b.ranked.length ? boardTable(id, b.ranked, true) : `<p class="empty">Nobody has ${MIN_RATED} rated games yet.</p>`;
    if (b.provisional.length) h += `<h3>Provisional (fewer than ${MIN_RATED} rated games)</h3>` + boardTable(id, b.provisional, false);
  }
  if (none.length) h += `<p class="muted small" style="margin-top:30px">No games yet: ${none.map(esc).join(', ')}.</p>`;
  return page('Stats & rankings', h);
}

// the profile of one player (by any spelling of their name or alias), or null if unknown
function renderPlayer(stats, name, aliasText) {
  const { key } = resolve(name, parseAliases(aliasText));
  const p = stats.players.get(key); if (!p) return null;
  const ids = ORDER.filter(id => p.games.has(id));
  let gm = 0, w = 0; for (const s of p.games.values()) { gm += s.games; w += s.wins; }
  let h = `<div class="top"><a class="btn" href="../../">← All stats</a><a class="btn" href="../../../home/">Main menu</a></div><h1>${esc(p.name)}</h1>`
    + `<div class="cards"><div class="card"><b>${gm}</b><span>games</span></div><div class="card"><b>${w}</b><span>wins</span></div><div class="card"><b>${pct(gm ? w / gm : 0)}</b><span>win rate</span></div><div class="card"><b>${ids.length}</b><span>different games</span></div></div>`;
  h += `<h2>By game</h2><div class="scroll"><table><thead><tr><th>Game</th><th>Rating</th><th title="Over the last ${TREND} rated games">Trend</th><th>Games</th><th>Wins</th><th>Win %</th><th class="det">Avg place</th><th class="det">Best score</th><th class="det">Avg score</th><th class="det">More</th></tr></thead><tbody>`
    + ids.map(id => { const s = p.games.get(id), b = stats.boards[id], rank = b.ranked.findIndex(r => r.key === key);
      const more = id === 'amberline' ? `tickets ${s.extras.tickets ? pct(s.extras.ticketsDone / s.extras.tickets) : '—'} · longest ${s.extras.longest || 0}×`
        : id === 'durak' ? `durak ${s.extras.durak || 0}×` : id === 'holdem' ? `biggest pot ${s.extras.pot || '—'}` : '';
      return `<tr><td><a href="../../#${esc(id)}" style="color:inherit">${esc(TITLES[id])}</a></td><td class="num"><b>${s.rating !== null ? s.rating : '—'}</b> <span class="muted small">${rank >= 0 ? '#' + (rank + 1) : s.rated ? 'provisional' : ''}</span></td><td>${trendCell(s)}</td>`
        + `<td class="num">${s.games}</td><td class="num">${s.wins}</td><td class="num">${pct(s.winRate)}</td><td class="num det">${num(s.avgPlace)}</td><td class="num det">${num(s.best)}${LOWER_BETTER.has(id) ? ' <span class="muted small">(low)</span>' : ''}</td><td class="num det">${num(s.avgScore)}</td><td class="det muted">${more}</td></tr>`; }).join('')
    + `</tbody></table></div>`;
  h += `<h3>Recent games</h3><div class="scroll"><table><thead><tr><th>Date</th><th>Game</th><th>Place</th><th class="det">Score</th><th>Rating</th></tr></thead><tbody>`
    + p.history.slice(-20).reverse().map(x => `<tr><td class="muted">${day(x.at)}</td><td>${esc(TITLES[x.game])}</td><td class="${x.win ? 'win' : ''}">${x.place} of ${x.of}</td><td class="num det">${num(x.score)}</td>`
      + `<td>${x.change !== null ? `<span class="${x.change > 0 ? 'up' : x.change < 0 ? 'down' : 'muted'}">${signed(x.change)}</span> → ${x.rating}` : `<span class="muted small">${x.bots ? 'with bots, unrated' : 'unrated'}</span>`}</td></tr>`).join('')
    + `</tbody></table></div>`;
  return page(p.name + ' · stats', h);
}
function renderMissing(name) {
  return page('Unknown player', `<div class="top"><a class="btn" href="../../">← All stats</a></div><h1>Unknown player</h1><p class="sub">No finished games on this server for “${esc(name)}”.</p>`);
}

// JSON for scripts: the leaderboards and overall table (no records, no player ids)
function toJSON(stats) {
  const out = { total: stats.total, ratedGames: stats.ratedGames, overall: stats.overall, games: {} };
  for (const [id, b] of Object.entries(stats.boards)) out.games[id] = { title: TITLES[id], games: b.games, ranked: b.ranked.map(r => ({ name: r.name, ...r.s })), provisional: b.provisional.map(r => ({ name: r.name, ...r.s })) };
  return out;
}

module.exports = { START, K, MIN_RATED, normName, parseAliases, resolve, eloChanges, entries, skipReason, getStats, changesFor, renderIndex, renderPlayer, renderMissing, toJSON,
  _reset: () => { fileCache.clear(); statsCache = null; } };
