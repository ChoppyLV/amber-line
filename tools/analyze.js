// Analyse game records:  npm run analyze -- <record.json | folder> …   [--baseline 120] [--no-baseline]
// For each game: balance (seat, goals vs their points, most contested routes/sites, score by source, length),
// per player (turns by action type, cards held at the end, goals taken/completed/failed, times blocked, points
// left on the table) and a comparison of each human with the bot baseline from simulated games (⚑ = unusual).
'use strict';
const fs = require('fs'), path = require('path');
const R = require('../shared/records.js');

// ---------------- arguments ----------------
const args = process.argv.slice(2);
const opt = k => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : null; };
const BASE_N = args.includes('--no-baseline') ? 0 : +(opt('baseline') || 120);
const files = [];
for (const a of args.filter((a, i) => !a.startsWith('--') && !(i > 0 && args[i - 1] === '--baseline'))) {
  if (!fs.existsSync(a)) { console.log('not found:', a); continue; }
  if (fs.statSync(a).isDirectory()) fs.readdirSync(a).filter(f => f.endsWith('.json')).forEach(f => files.push(path.join(a, f)));
  else files.push(a);
}
if (!files.length) { console.log('usage: npm run analyze -- <record.json | folder> …  [--baseline N] [--no-baseline]'); process.exit(1); }

const inc = (o, k, n) => { o[k] = (o[k] || 0) + (n === undefined ? 1 : n); };
const sum = o => Object.values(o || {}).reduce((s, x) => s + x, 0);
const mean = a => a.length ? a.reduce((s, x) => s + x, 0) / a.length : 0;
const sd = a => { const m = mean(a); return Math.sqrt(mean(a.map(x => (x - m) ** 2))); };
const pct = x => (100 * x).toFixed(0) + '%';
const f1 = x => (Math.round(x * 10) / 10).toString();

// ---------------- per-game extraction: { game: {…}, players: { pid: { m: {metric: number}, info: {…} } } } ----------------
const EXTRACT = {
  // any game without its own extractor: score by player, actions by type (games under games/)
  generic(rec) {
    const P = {}; rec.players.forEach(p => P[p.id] = { turns: {} });
    const g = R.replay(rec, (g, x) => inc(P[x.p].turns, x.a.type));
    const players = {};
    (g.results || []).forEach(r => { players[r.id] = { m: { score: typeof r.score === 'number' ? r.score : 0, won: g.winner === r.id ? 1 : 0, ...prefix('actions: ', P[r.id] ? P[r.id].turns : {}) }, info: r.detail || '' }; });
    return { g, players, length: `${rec.actions.length} actions`, sources: (g.results || []).map(r => `${name(rec, r.id)}: ${r.score}${r.detail ? ' (' + r.detail + ')' : ''}`), goals: '', contested: '', first: '' };
  },
  amberline(rec) {
    const { MAP } = R.game('amberline'), B = require('../src/bot.js');
    const P = {}; rec.players.forEach(p => P[p.id] = { turns: {}, blocked: 0 });
    const blockedBy = {}, claims = [];
    const g = R.replay(rec, (g, x) => {
      const p = g.players.find(q => q.id === x.p), pm = P[x.p];
      if (g.phase === 'play' && g.players[g.turn].id === x.p && g.drawn === 0 && !p.pending) {
        const k = { claim: 'claim a route', drawDeck: 'draw cards', drawFaceUp: 'draw cards', drawTickets: 'draw tickets', buildStation: 'build station', pass: 'pass' }[x.a.type]; if (k) inc(pm.turns, k);
      }
      if (x.a.type === 'claim') {
        const r = MAP.routes[x.a.routeId]; claims.push(r.id);
        // blocked: the route was on another player's cheapest path for an unfinished ticket
        g.players.forEach(q => { if (q.id === x.p) return;
          const w = B.wanted(g, q, MAP); if (w.some(z => z.id === r.id || (g.players.length < 4 && r.twin !== null && z.id === r.twin))) { P[q.id].blocked++; inc(blockedBy, r.id); } });
      }
    });
    const st = !!(rec.options && rec.options.stations);
    const routeName = id => { const r = MAP.routes[id]; return `${MAP.cities[r.a].name}–${MAP.cities[r.b].name}`; };
    const bands = {}; (g.results || []).forEach(r => r.tickets.forEach(t => { const pts = Math.abs(t.pts), b = pts >= 18 ? '18+' : pts >= 12 ? '12–13' : pts >= 9 ? '9–11' : '5–7'; bands[b] = bands[b] || { n: 0, ok: 0 }; bands[b].n++; if (t.ok) bands[b].ok++; }));
    const players = {};
    g.results.forEach(r => { const p = g.players.find(q => q.id === r.id), pm = P[r.id], failed = r.tickets.filter(t => !t.ok);
      players[r.id] = { m: { score: r.total, won: r.id === g.results[0].id ? 1 : 0, 'route points': r.routePts, 'ticket points': r.ticketPts, 'longest bonus': r.bonus, 'tickets taken': r.tickets.length, 'tickets done': r.done,
        'ticket completion %': r.tickets.length ? 100 * r.done / r.tickets.length : 0, 'cards held at end': sum(p.hand), 'times blocked': pm.blocked,
        'points lost on failed tickets': -failed.reduce((s, t) => s + t.pts, 0), 'trains left': p.trains,
        ...(st ? { 'stations built': 3 - r.stationsUnused, 'stations unused': r.stationsUnused, 'station points': r.stationPts,
          'routes borrowed by stations': r.stations.filter(x => x.routeId !== null).length, 'tickets saved by stations': r.tickets.filter(t => t.station).length } : {}),
        ...prefix('turns: ', pm.turns) },
        info: `tickets ${r.done}/${r.tickets.length} done${st && r.stations.length ? ', stations: ' + r.stations.map(x => MAP.cities[x.city].name + (x.routeId !== null ? ' (used ' + routeName(x.routeId) + ')' : ' (unused)')).join(', ') : ''}${failed.length ? ', failed: ' + failed.map(t => `${MAP.cities[MAP.tickets[t.id].a].name}–${MAP.cities[MAP.tickets[t.id].b].name} (${t.pts})` ).join(', ') : ''}` }; });
    return { g, players,
      length: `${claims.length} routes claimed, ${sum(Object.values(P).reduce((o, p) => (Object.entries(p.turns).forEach(([k, v]) => inc(o, k, v)), o), {}))} turns`,
      sources: g.results.map(r => `${name(rec, r.id)}: routes ${r.routePts}, tickets ${r.ticketPts >= 0 ? '+' : ''}${r.ticketPts}, longest ${r.bonus}${st ? ', stations +' + r.stationPts : ''}`),
      goals: 'tickets done by value: ' + Object.keys(bands).sort().map(b => `${b} pts ${bands[b].ok}/${bands[b].n}`).join(' · '),
      contested: 'routes that blocked others most: ' + (Object.keys(blockedBy).sort((a, b) => blockedBy[b] - blockedBy[a]).slice(0, 5).map(id => `${routeName(id)} (${blockedBy[id]})`).join(', ') || 'none'),
      first: 'first routes claimed: ' + claims.slice(0, 5).map(routeName).join(', ') + (st ? `
  stations: ${Object.keys(g.stations).length} built, ${sum(g.results.map(r => r.stationsUnused))} unused, ${g.results.reduce((n, r) => n + r.tickets.filter(t => t.station).length, 0)} ticket(s) saved by stations` : '') };
  },
  driftholm(rec) {
    const E = R.game('driftholm').E;
    const P = {}; rec.players.forEach(p => P[p.id] = { turns: {}, robbed: 0, discarded: 0, trades: 0 });
    const raided = {};
    const g = R.replay(rec, (g, x) => {
      const pm = P[x.p], a = x.a;
      const k = { roll: 'turns (rolls)', placeTrail: 'build trail', placeHamlet: 'build hamlet', upgrade: 'build town', buyCharter: 'buy charter', playCharter: 'play charter', bankTrade: 'bank trade', confirmTrade: 'player trade', offerTrade: 'offer trade' }[a.type];
      if (k && g.phase === 'play') inc(pm.turns, k);
      if (a.type === 'moveRobber') { inc(raided, a.hex); if (a.victim) P[a.victim].robbed++; }
      if (a.type === 'discard') pm.discarded += sum(a.res);
      if (a.type === 'confirmTrade') { pm.trades++; if (P[a.with]) P[a.with].trades++; }
    });
    const players = {};
    g.results.forEach(r => { const p = g.players.find(q => q.id === r.id), pm = P[r.id], dev = sum(p.dev);
      players[r.id] = { m: { 'victory points': r.vp, won: g.winner === r.id ? 1 : 0, hamlets: r.hamlets, towns: r.towns, monuments: r.monuments || 0,
        'strongest watch': r.army ? 1 : 0, 'longest trail': r.longest ? 1 : 0, 'cards held at end': E.total(p.res) + dev, 'charters unplayed': dev - (p.dev.monument || 0),
        'times robbed': pm.robbed, 'cards discarded on 7': pm.discarded, 'trades done': pm.trades, ...prefix('', pm.turns) }, info: '' }; });
    const T = { forest: 'Pinewood', claypit: 'Claybank', meadow: 'Meadow', field: 'Barley field', crag: 'Crag', dunes: 'Dunes' };
    return { g, players, length: `${Object.values(P).reduce((s, p) => s + (p.turns['turns (rolls)'] || 0), 0)} turns`,
      sources: g.results.map(r => `${name(rec, r.id)}: ${r.hamlets} hamlets, ${r.towns} towns (×2), ${r.monuments || 0} monuments${r.army ? ', watch +2' : ''}${r.longest ? ', trail +2' : ''} = ${r.vp}`),
      goals: '', contested: 'tiles raided most: ' + (Object.keys(raided).sort((a, b) => raided[b] - raided[a]).slice(0, 5).map(h => `${T[g.board.hexes[h].terrain]} ${g.board.hexes[h].num || ''} (${raided[h]})`).join(', ') || 'none'), first: '' };
  },
  echoisle(rec) {
    const E = R.game('echoisle').E;
    const P = {}; rec.players.forEach(p => P[p.id] = { turns: {}, hexed: 0, potsWon: 0, potsLost: 0 });
    const bidsOn = {}, stops = {};
    let snap = null;
    const g = R.replay(rec, (g, x) => {
      const pm = P[x.p], a = x.a;
      inc(pm.turns, { commit: 'bid (open/back/raise)', bid: 'bid (open/back/raise)', pass: 'pass', hex: 'hex', take: g.draw && g.draw.stage === 'buy' ? 'buy card' : 'take card', skip: 'skip buying', presson: 'press on', reveal: 'reveal', event: 'event', discard: 'discard', pick: 'pick', onward: 'press on (lead)', continue: 'let it stop' }[a.type] || a.type);
      if ((a.type === 'commit' || a.type === 'bid') && a.dest) inc(bidsOn, a.dest);
      if (a.type === 'hex') P[a.target].hexed++;
      snap = g.phase === 'bid' ? (g.bid.mode === 'classic' ? (g.bid.high ? [g.bid.high.pid] : []) : [].concat(...g.bid.pots.map(pt => pt.contribs.filter(c => c.amount > 0).map(c => c.pid)))) : null;
    }, (g, x) => {
      if (snap && g.phase !== 'bid') {   // the bidding just ended
        const won = new Set((g.lastMove.payers || []).filter(c => c.amount > 0).map(c => c.pid));
        snap.forEach(pid => { if (won.has(pid)) P[pid].potsWon++; else P[pid].potsLost++; });
        inc(stops, g.lastMove.legs ? g.lastMove.legs[0].to : g.lastMove.to);
      }
    });
    const dests = {};
    const players = {};
    g.results.forEach(r => { const p = g.players.find(q => q.id === r.id), pm = P[r.id], d = E.DESTINY[r.destinyId];
      const unplayed = r.unplayedT.reduce((s, id) => s + E.GOAL[id].value, 0);
      if (d) { dests[d.name] = dests[d.name] || []; dests[d.name].push(`${r.destiny}/${d.full}`); }
      players[r.id] = { m: { score: r.total, won: g.winner === r.id ? 1 : 0, gold: r.gold, treasures: r.treasures, curses: r.curses, bonus: r.bonus, destiny: r.destiny,
        'destiny % of max': d ? 100 * r.destiny / d.full : 0, 'pots won': pm.potsWon, 'pots lost': pm.potsLost, 'times hexed': pm.hexed,
        'cards held at end': E.handSize(p.hand), 'unplayed treasure points': unplayed, 'points left on the table': unplayed + (d ? d.full - r.destiny : 0), ...prefix('turns: ', pm.turns) },
        info: d ? `destiny ${d.name}: ${r.destiny}/${d.full}` : '' }; });
    return { g, players, length: `${g.stats.bids.length} rounds, avg winning pot ${f1(mean(g.stats.bids))}`,
      sources: g.results.map(r => `${name(rec, r.id)}: gold ${r.gold}, treasures +${r.treasures}, curses ${r.curses}, bonus +${r.bonus}, destiny +${r.destiny} = ${r.total}`),
      goals: 'destinies (points / max): ' + Object.keys(dests).map(n => `${n} ${dests[n].join(', ')}`).join(' · '),
      contested: 'sites bid on most: ' + Object.keys(bidsOn).sort((a, b) => bidsOn[b] - bidsOn[a]).slice(0, 5).map(s => `${E.SITE[s].name} (${bidsOn[s]})`).join(', '), first: '' };
  },
};
function prefix(p, o) { const out = {}; for (const k in o) out[p + k] = o[k]; return out; }
function name(rec, pid) { const p = rec.players.find(q => q.id === pid); return p ? p.name + (p.bot ? ' 🤖' : '') : pid; }

// ---------------- bot baseline (simulated games, cached per game + player count + options) ----------------
const baseCache = {};
function baseline(rec) {
  if (!BASE_N) return null;
  const key = rec.game + ':' + rec.players.length + ':' + JSON.stringify(rec.options || {});
  if (baseCache[key]) return baseCache[key];
  const per = {}, seatWins = Array(rec.players.length).fill(0);
  for (let k = 0; k < BASE_N; k++) {
    const { rec: sim } = R.simulate(rec.game, rec.players.length, { options: rec.options || undefined, seed: 9000 + k });
    if (!sim.results) continue;
    const ex = EXTRACT[rec.game](sim);
    Object.values(ex.players).forEach(p => { for (const m in p.m) (per[m] = per[m] || []).push(p.m[m]); });
    const ws = sim.players.find(p => p.id === sim.winner); if (ws) seatWins[ws.seat]++;
  }
  // metrics a player never had count as 0
  const n = BASE_N * rec.players.length; for (const m in per) while (per[m].length < n) per[m].push(0);
  return baseCache[key] = { per, seatWins, n: BASE_N };
}

// ---------------- report ----------------
const seatAgg = {};
for (const file of files) {
  let rec; try { rec = JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { console.log(`\n${file}: not a JSON record`); continue; }
  const err = R.checkRecord(rec, R.GAMES); if (err) { console.log(`\n${file}: not a valid record (${err})`); continue; }
  let ex; try { ex = (EXTRACT[rec.game] || EXTRACT.generic)(rec); } catch (e) { console.log(`\n${file}: replay failed (${e.message}) — was it recorded with an older version of the game?`); continue; }
  const noNames = x => JSON.stringify(x, (k, v) => k === 'name' ? undefined : v);
  const same = noNames(ex.g.results) === noNames(rec.results);
  const mins = (Date.parse(rec.endedAt) - Date.parse(rec.startedAt)) / 60000;
  const winner = rec.players.find(p => p.id === (rec.winner || R.winnerOf(ex.g)));
  console.log('\n' + '='.repeat(100));
  console.log(`${rec.game} · ${rec.endedAt.slice(0, 16).replace('T', ' ')} · ${f1(mins)} min · ${rec.players.length} players${rec.options ? ' · ' + JSON.stringify(rec.options) : ''}${rec.sandbox ? ' · practice' : ''} · ${path.basename(file)}`);
  if (!same) console.log('  ⚠ the replay does not reproduce the recorded results (recorded with a different version of the game?) — numbers below come from the replay');
  console.log(`  seats: ${rec.players.map(p => `${p.seat + 1}. ${name(rec, p.id)}`).join('  ')}   winner: ${winner ? name(rec, winner.id) + ' (seat ' + (winner.seat + 1) + ')' : '—'}`);
  if (winner) { const k = rec.game + ' ' + rec.players.length + 'p'; seatAgg[k] = seatAgg[k] || { games: 0, wins: Array(rec.players.length).fill(0) }; seatAgg[k].games++; seatAgg[k].wins[winner.seat]++; }
  console.log('\n  BALANCE');
  console.log(`  length: ${ex.length}`);
  ex.sources.forEach(s => console.log('  score: ' + s));
  if (ex.goals) console.log('  ' + ex.goals);
  if (ex.contested) console.log('  ' + ex.contested);
  if (ex.first) console.log('  ' + ex.first);
  const base = baseline(rec);
  if (base) console.log(`  bot baseline seat win rates (${base.n} games): ${base.seatWins.map((w, i) => `seat ${i + 1} ${pct(w / base.n)}`).join(', ')}`);
  console.log('\n  PLAYERS');
  for (const p of rec.players) {
    const pm = ex.players[p.id]; if (!pm) continue;
    console.log(`\n  ${p.seat + 1}. ${name(rec, p.id)}${pm.info ? ' — ' + pm.info : ''}`);
    const metrics = Object.keys(pm.m).concat(base ? Object.keys(base.per).filter(m => !(m in pm.m)) : []);
    for (const m of metrics) {
      const v = pm.m[m] || 0;
      let line = `     ${m.padEnd(34)} ${f1(v).padStart(6)}`;
      if (base && base.per[m] && !p.bot) {
        const a = base.per[m], mu = mean(a), s = sd(a), z = s ? (v - mu) / s : 0;
        line += `   bots ${f1(mu).padStart(6)} ± ${f1(s).padEnd(5)}${Math.abs(z) >= 1.5 ? (z > 0 ? '  ⚑ high' : '  ⚑ low') : ''}`;
      }
      console.log(line);
    }
  }
}
if (Object.keys(seatAgg).length && files.length > 1) {
  console.log('\n' + '='.repeat(100) + '\nWIN RATE BY SEAT (all analysed games)');
  for (const k in seatAgg) console.log(`  ${k}: ${seatAgg[k].wins.map((w, i) => `seat ${i + 1} ${w}/${seatAgg[k].games}`).join(', ')}`);
}
