// Echo Isle sim report: plays bot games and prints the numbers used to tune the deck and the bots (spec §6, §10 M4).
//   node echoisle/tests/report.js [--games 800] [--mode shared|classic] [--deck boat=18,flyer=5] [--cfg greed=1.4,goldWeight=2.5]
// Targets (spec): average winning pot ~3–5; all four land/water card types useful; flyers scarce; every destiny achievable.
'use strict';
const E = require('../src/engine.js');
const Bot = require('../src/bot.js');
const arg = k => { const i = process.argv.indexOf('--' + k); return i > 0 ? process.argv[i + 1] : null; };
const kv = s => Object.fromEntries((s || '').split(',').filter(Boolean).map(x => { const [k, v] = x.split('='); return [k, +v]; }));
const N = +(arg('games') || 800), mode = arg('mode') || 'shared';
Object.assign(E.DECK_COUNT, kv(arg('deck'))); Object.assign(Bot.CFG, kv(arg('cfg')));

const avg = a => a.length ? a.reduce((x, y) => x + y, 0) / a.length : 0;
const f1 = x => x.toFixed(1), f2 = x => x.toFixed(2), pct = x => (100 * x).toFixed(0) + '%';
const by = {};   // per player count
const all = { paid: {}, events: {}, dest: {}, destFull: {}, kinds: {}, seatWins: {}, seatGames: {} };
for (let k = 0; k < N; k++) {
  const n = 3 + (k % 4), g = E.newGame({ bidding: mode });
  for (let i = 0; i < n; i++) E.addPlayer(g, 'p' + i, 'P' + i, 't' + i);
  E.start(g);
  const firstLeader = g.leader;
  let steps = 0;
  while (g.phase !== 'over' && steps++ < 40000) { const id = Bot.actor(g); E.act(g, id, Bot.next(g, id)); }
  if (g.phase !== 'over') { console.log('game did not finish'); continue; }
  const s = by[n] = by[n] || { games: 0, pots: [], zero: 0, potsPerRound: [], backers: [], air: 0, jokers: 0, press: 0, bonus: 0, detour: 0, events: 0, rounds: [], win: [], last: [], gold: [], tre: [], cur: [], bon: [], des: [], handEnd: [], sea: [] };
  s.games++;
  s.pots.push(...g.stats.bids); s.zero += g.stats.bids.filter(b => b === 0).length; s.potsPerRound.push(...g.stats.pots); s.backers.push(...g.stats.backers);
  s.air += g.stats.air; s.jokers += g.stats.jokers; s.press += g.stats.pressOns; s.bonus += g.stats.bonuses; s.detour += g.stats.detours;
  s.events += Object.values(g.stats.events).reduce((a, b) => a + b, 0); s.rounds.push(g.stats.bids.length); s.sea.push(g.seaVoyages);
  const R = g.results; s.win.push(R[0].total); s.last.push(R[R.length - 1].total);
  R.forEach(r => { s.gold.push(r.gold); s.tre.push(r.treasures); s.cur.push(r.curses); s.bon.push(r.bonus); s.des.push(r.destiny);
    const d = E.DESTINY[r.destinyId]; (all.dest[d.id] = all.dest[d.id] || []).push(r.destiny); if (r.destiny === d.full) all.destFull[d.id] = (all.destFull[d.id] || 0) + 1; (all.kinds[d.kind] = all.kinds[d.kind] || []).push(r.destiny); });
  g.players.forEach(p => s.handEnd.push(E.handSize(p.hand)));
  for (const c in g.stats.paid) all.paid[c] = (all.paid[c] || 0) + g.stats.paid[c];
  for (const c in g.stats.events) all.events[c] = (all.events[c] || 0) + g.stats.events[c];
  // seat fairness: seat 0 = the first leader
  g.players.forEach((p, i) => { const seat = (i - firstLeader + n) % n, key = n + ':' + seat; all.seatGames[key] = (all.seatGames[key] || 0) + 1; if (p.id === g.winner) all.seatWins[key] = (all.seatWins[key] || 0) + 1; });
}

const deckTotal = Object.values(E.DECK_COUNT).reduce((a, b) => a + b, 0);
console.log(`Echo Isle sim report — ${N} bot games (${mode} bidding), deck ${deckTotal} cards, bot ${JSON.stringify(Bot.CFG)}`);
console.log('\nplayers | avg pot | 0-pots | pots/rnd | 2+ backers | air/g | jokers/g | press/g | bonus/g | detour/g | events/g | rounds | winner | last | gold left');
for (const n of Object.keys(by)) { const s = by[n], G = s.games;
  console.log(`   ${n}    |  ${f2(avg(s.pots))}   |  ${pct(s.zero / s.pots.length).padStart(3)}   |   ${f2(avg(s.potsPerRound))}   |    ${pct(s.backers.filter(x => x > 1).length / s.backers.length).padStart(3)}     | ${f1(s.air / G).padStart(4)}  |  ${f1(s.jokers / G).padStart(4)}    |  ${f1(s.press / G)}    |  ${f1(s.bonus / G)}    |   ${f1(s.detour / G)}    |   ${f1(s.events / G)}    |  ${f1(avg(s.rounds))}  |  ${f1(avg(s.win))}  | ${f1(avg(s.last))} |  ${f1(avg(s.gold))}`); }
const S = Object.values(by), cat = k => [].concat(...S.map(s => s[k]));
const allPots = cat('pots');
console.log(`\nall: avg winning pot ${f2(avg(allPots))} (target 3–5) · median ${allPots.slice().sort((a, b) => a - b)[allPots.length >> 1]} · max ${Math.max(...allPots)} · sea voyages/game ${f1(avg(cat('sea')))} · cards in hand at the end ${f1(avg(cat('handEnd')))}`);
console.log(`points per player: gold ${f1(avg(cat('gold')))} · treasures ${f1(avg(cat('tre')))} · curses ${f1(avg(cat('cur')))} · bonus ${f1(avg(cat('bon')))} · destiny ${f1(avg(cat('des')))}`);
const paidTot = Object.values(all.paid).reduce((a, b) => a + b, 0);
console.log('\ncards spent on winning pots (share): ' + Object.keys(all.paid).sort((a, b) => all.paid[b] - all.paid[a]).map(c => `${E.CARD[c].name} ${pct(all.paid[c] / paidTot)}`).join(' · '));
console.log('per card in the deck (spent / copies / game): ' + E.TRAVEL.map(c => `${E.CARD[c].name} ${f2((all.paid[c] || 0) / E.DECK_COUNT[c] / N)}`).join(' · '));
console.log('events per game: ' + E.EVENTS.map(e => `${E.CARD[e].name} ${f2((all.events[e] || 0) / N)}`).join(' · '));
console.log('\ndestiny kinds (avg points): ' + Object.keys(all.kinds).map(k => `${k} ${f1(avg(all.kinds[k]))}`).join(' · '));
const dv = E.DESTINIES.map(d => ({ d, a: avg(all.dest[d.id] || []), full: (all.destFull[d.id] || 0) / ((all.dest[d.id] || []).length || 1) }));
console.log('destinies (avg / full %): ' + dv.map(x => `${x.d.name} ${f1(x.a)}/${pct(x.full)}`).join(' · '));
console.log(`  range ${f1(Math.min(...dv.map(x => x.a)))}–${f1(Math.max(...dv.map(x => x.a)))}`);
console.log('\nwin rate by seat (seat 0 = first leader): ' + Object.keys(by).map(n => `${n}p: ` + Array.from({ length: +n }, (_, s) => pct((all.seatWins[n + ':' + s] || 0) / (all.seatGames[n + ':' + s] || 1))).join(' ')).join(' | '));
