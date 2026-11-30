// Baltic Tycoon sim report: bot games per table size, printing game length, how games end, win rate by seat,
// how often colour groups get completed (and when), and the money flow per game.
//   npm run report:tycoon -- [--games N] [--rounds R] [--cash C] [--parking pot] [--salary double] [--auctions off]
'use strict';
const T = require('../../../shared/testkit.js')('tycoon');
const { E } = T;
const D = E.D;
const args = process.argv.slice(2), arg = (k, d) => { const i = args.indexOf('--' + k); return i >= 0 ? args[i + 1] : d; };
const N = +arg('games', 200);
const options = { rounds: +arg('rounds', 30), cash: +arg('cash', 1500), parking: arg('parking', 'off'), salary: arg('salary', 'single'), auctions: arg('auctions', 'on') };
const pct = (a, b) => b ? (100 * a / b).toFixed(0) + '%' : '–';
const avg = (a, b) => b ? (a / b).toFixed(1) : '–';
console.log('Baltic Tycoon sim report —', N, 'bot games per table size, options', JSON.stringify(options), '\n');
const groups = Object.keys(D.GROUPS);
for (const size of [2, 3, 4, 5, 6]) {
  let rounds = 0, byBankrupt = 0, bankrupts = 0, setsDone = 0, firstSet = 0, firstSetN = 0;
  const seatWins = Array(size).fill(0), groupDone = Object.fromEntries(groups.map(k => [k, 0]));
  const flow = { rent: 0, tax: 0, salary: 0, buys: 0, auctions: 0, buildings: 0, trades: 0, tradeCash: 0, cardsIn: 0, cardsOut: 0, jail: 0, pot: 0 };
  for (let k = 0; k < N; k++) {
    const g = T.newGame(size, options, 5000 + k * 101 + size);
    const firstSeat = g.turn;
    const r = T.play(g, { maxSteps: 80000 });
    if (r.err) { console.log('error', r.err); continue; }
    rounds += Math.min(g.round, options.rounds || g.round);
    if (g.players.filter(p => !p.bankrupt).length === 1) byBankrupt++;
    bankrupts += g.out.length;
    // win rate by seat in turn order (seat 0 = who rolled first)
    const w = g.players.findIndex(p => p.id === g.winner); if (w >= 0) seatWins[(w - firstSeat + size) % size]++;
    const s = Object.entries(g.stats.sets); setsDone += s.length;
    s.forEach(([grp]) => groupDone[grp]++);
    if (s.length) { firstSet += Math.min(...s.map(x => x[1])); firstSetN++; }
    for (const key of Object.keys(flow)) flow[key] += g.stats[key];
  }
  console.log(`== ${size} players ==`);
  console.log(`  length: ${avg(rounds, N)} rounds on average · ended by bankruptcy (one player left): ${pct(byBankrupt, N)} · bankrupt players per game ${avg(bankrupts, N)}`);
  console.log(`  win rate by turn order: ${seatWins.map((x, i) => `#${i + 1} ${pct(x, N)}`).join('  ')}`);
  console.log(`  colour groups completed per game ${avg(setsDone, N)} · first set in round ${avg(firstSet, firstSetN)} · games with at least one set ${pct(firstSetN, N)}`);
  console.log(`  how often each group was completed: ${groups.map(k => `${k} ${pct(groupDone[k], N)}`).join(' · ')}`);
  console.log(`  money per game: salary ${avg(flow.salary, N)}, rent ${avg(flow.rent, N)}, taxes ${avg(flow.tax, N)}, jail fees ${avg(flow.jail, N)}, cards +${avg(flow.cardsIn, N)} / −${avg(flow.cardsOut, N)}, jackpots ${avg(flow.pot, N)}`);
  console.log(`  spent per game: buying ${avg(flow.buys, N)}, auctions ${avg(flow.auctions, N)}, buildings ${avg(flow.buildings, N)} · trades ${avg(flow.trades, N)} (cash ${avg(flow.tradeCash, N)})\n`);
}
