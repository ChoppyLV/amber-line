// Amber Line stations (lobby option): rule unit tests + bot sims with stations on and off.
// Stations off must reproduce the games from before stations existed exactly (fingerprint below).
// Run: node tests/stations.test.js (part of npm test and npm run test:amber)
'use strict';
const E = require('../src/engine.js'); const MAP = require('../src/map.json'); E.setMap(MAP);
const R = require('../shared/records.js');
const { fingerprint } = require('./amber-fingerprint.js');
let fails = 0;
const check = (name, ok, extra) => { if (!ok) { fails++; console.log('FAIL', name, extra === undefined ? '' : extra); } };
const throws = (fn, re) => { try { fn(); return false; } catch (e) { return re ? re.test(e.message) : true; } };
const hand = (o) => { const h = { loco: 0 }; E.COLORS.forEach(c => h[c] = 0); return Object.assign(h, o || {}); };
const cards = g => g.deck.length + g.discard.length + g.faceUp.filter(Boolean).length + g.players.reduce((s, p) => s + Object.values(p.hand).reduce((a, b) => a + b, 0), 0);

// a started 2-player game in play, stations on unless said otherwise
function game(opts, n) {
  const g = E.newGame(opts === undefined ? { stations: true } : opts);
  for (let i = 0; i < (n || 2); i++) E.addPlayer(g, 'p' + i, 'P' + i, 't' + i);
  E.start(g, 12345);
  g.players.forEach(p => E.act(g, p.id, { type: 'keepTickets', ids: p.pending.slice(0, 2) }));
  return g;
}
const cur = g => g.players[g.turn];
// move a card count out of the deck into a hand (keeps the 110-card total)
function give(g, p, color, n) { for (let i = 0; i < n; i++) { const k = g.deck.indexOf(color); if (k < 0) throw new Error('no ' + color + ' left in deck'); g.deck.splice(k, 1); p.hand[color]++; } }
function emptyHand(g, p) { for (const c in p.hand) { for (let i = 0; i < p.hand[c]; i++) g.discard.push(c); p.hand[c] = 0; } }

// ---------------- lobby option ----------------
{
  const g = E.newGame(); E.addPlayer(g, 'h', 'Host', 'th'); E.addPlayer(g, 'x', 'X', 'tx');
  check('stations are off by default', g.options.stations === false);
  check('only the host changes options', throws(() => E.act(g, 'x', { type: 'setOption', key: 'stations', value: true }), /host/));
  check('option value must be true/false', throws(() => E.act(g, 'h', { type: 'setOption', key: 'stations', value: 'yes' })));
  check('unknown option rejected', throws(() => E.act(g, 'h', { type: 'setOption', key: 'tunnels', value: true })));
  E.act(g, 'h', { type: 'setOption', key: 'stations', value: true });
  check('host turns stations on', g.options.stations === true);
  check('no other actions in the lobby', throws(() => E.act(g, 'h', { type: 'drawDeck' })));
  E.start(g, 1);
  check('3 stations each at the start', g.players.every(p => p.stationsLeft === 3));
  check('setOption refused once started', throws(() => E.act(g, g.players[0].id, { type: 'setOption', key: 'stations', value: false })));
  const v = E.view(g, 'h');
  check('view carries options, stations and stations left', v.options.stations === true && typeof v.stations === 'object' && v.players.every(p => p.stationsLeft === 3));
  check('view still hides other hands', v.players.find(p => p.id === 'x').hand === null);
  g.phase = 'over'; E.rematch(g);
  check('rematch keeps the stations option', g.options.stations === true && g.phase === 'lobby');
  const off = game(null);
  check('stations off: nobody has stations', off.players.every(p => p.stationsLeft === undefined));
  check('stations off: building refused', throws(() => E.act(off, cur(off).id, { type: 'buildStation', city: 'RIX', color: 'loco' }), /not used/));
}

// ---------------- building: cost, one per city, ends the turn ----------------
{
  const g = game(); const p = cur(g), q = g.players.find(x => x !== p);
  emptyHand(g, p);
  check('1st station costs 1', E.stationCost(p) === 1);
  check('cannot build with no cards', throws(() => E.act(g, p.id, { type: 'buildStation', city: 'RIX', color: 'red' })));
  give(g, p, 'red', 1);
  const turn = g.turn;
  E.act(g, p.id, { type: 'buildStation', city: 'RIX', color: 'red' });
  check('1st station took 1 card', p.hand.red === 0 && p.stationsLeft === 2 && g.stations.RIX === p.id);
  check('building a station ends the turn', g.turn !== turn && cur(g) === q && g.drawn === 0);
  check('110 cards after building', cards(g) === 110, cards(g));
  // one station per city, any player
  give(g, q, 'blue', 1);
  check('one station per city', throws(() => E.act(g, q.id, { type: 'buildStation', city: 'RIX', color: 'blue' }), /already has a station/));
  check('unknown city rejected', throws(() => E.act(g, q.id, { type: 'buildStation', city: 'XXX', color: 'blue' })));
  E.act(g, q.id, { type: 'drawDeck' });
  check('no station after drawing a card', throws(() => E.act(g, q.id, { type: 'buildStation', city: 'TLL', color: 'blue' }), /drawing/));
  E.act(g, q.id, { type: 'drawDeck' });
  // 2nd: 2 cards of one colour; mixed colours are not allowed, locomotives are wild
  emptyHand(g, p); give(g, p, 'red', 1); give(g, p, 'blue', 1);
  check('2nd station costs 2', E.stationCost(p) === 2);
  check('2nd station: two different colours refused', throws(() => E.act(g, p.id, { type: 'buildStation', city: 'TLL', color: 'red' })) && throws(() => E.act(g, p.id, { type: 'buildStation', city: 'TLL', color: 'blue' })));
  give(g, p, 'loco', 1);
  E.act(g, p.id, { type: 'buildStation', city: 'TLL', color: 'red' });
  check('2nd station: 1 red + 1 loco', p.hand.red === 0 && p.hand.loco === 0 && p.hand.blue === 1 && p.stationsLeft === 1);
  E.act(g, q.id, { type: 'drawDeck' }); E.act(g, q.id, { type: 'drawDeck' });
  // 3rd: 3 of one colour, or all locomotives
  emptyHand(g, p); give(g, p, 'green', 2);
  check('3rd station costs 3', E.stationCost(p) === 3 && E.stationOptions(p).length === 0);
  give(g, p, 'loco', 3);
  const opts = E.stationOptions(p).map(o => o.key).sort().join();
  check('3rd station options: green+loco or 3 locos', opts === 'green,loco', opts);
  E.act(g, p.id, { type: 'buildStation', city: 'HEL', color: 'loco' });
  check('3rd station paid with 3 locos', p.hand.loco === 0 && p.hand.green === 2 && p.stationsLeft === 0);
  E.act(g, q.id, { type: 'drawDeck' }); E.act(g, q.id, { type: 'drawDeck' });
  give(g, p, 'loco', 3);
  check('no 4th station', throws(() => E.act(g, p.id, { type: 'buildStation', city: 'WAW', color: 'loco' }), /no stations left/) && E.stationOptions(p).length === 0);
  check('stations use no trains', p.trains === 45);
  check('110 cards at the end', cards(g) === 110, cards(g));
}

// ---------------- end of game: route choice, longest route, +4 per unused station (tiny test map) ----------------
{
  // P –0– Q –1– R –2– S –3– T      (lengths 1, 1, 2, 3)
  const tiny = { cities: { P: { name: 'P' }, Q: { name: 'Q' }, R: { name: 'R' }, S: { name: 'S' }, T: { name: 'T' } },
    routes: [{ id: 0, a: 'P', b: 'Q', len: 1, color: 'red', twin: null }, { id: 1, a: 'Q', b: 'R', len: 1, color: 'red', twin: null },
      { id: 2, a: 'R', b: 'S', len: 2, color: 'red', twin: null }, { id: 3, a: 'S', b: 'T', len: 3, color: 'red', twin: null }],
    tickets: [{ id: 0, a: 'P', b: 'Q', pts: 5 }, { id: 1, a: 'Q', b: 'R', pts: 7 }, { id: 2, a: 'R', b: 'T', pts: 9 }, { id: 3, a: 'P', b: 'T', pts: 20 }] };
  E.setMap(tiny);
  const end = (setup) => {
    const g = E.newGame({ stations: true }); E.addPlayer(g, 'a', 'A', 'ta'); E.addPlayer(g, 'b', 'B', 'tb');
    g.phase = 'play'; g.players.forEach(p => { p.stationsLeft = 3; p.color = '#000'; });
    setup(g, g.players[0], g.players[1]);
    g.players.forEach(p => p.score = Object.keys(g.claimed).filter(id => g.claimed[id] === p.id).reduce((s, id) => s + E.ROUTE_PTS[tiny.routes[id].len], 0));
    E.finish(g); return g.results;
  };
  const rA = rs => rs.find(r => r.id === 'a');
  // two stations compete for route 1 (Q–R): station Q alone would pick it (7 > 5), but the best combination is
  // Q → P–Q and R → Q–R, completing both tickets (+12 instead of +7 −5)
  let res = end((g, a, b) => { g.claimed = { 0: 'b', 1: 'b' }; g.stations = { Q: 'a', R: 'a' }; a.stationsLeft = 1; a.tickets = [0, 1]; });
  let A = rA(res);
  check('best combination of station routes wins', A.ticketPts === 12 && A.tickets.every(t => t.ok && t.station), JSON.stringify(A));
  check('each station used a different route', JSON.stringify(A.stations) === JSON.stringify([{ city: 'Q', routeId: 0 }, { city: 'R', routeId: 1 }]), JSON.stringify(A.stations));
  // a station whose routes help nothing uses none
  res = end((g, a, b) => { g.claimed = { 0: 'b', 2: 'a', 3: 'a' }; g.stations = { P: 'a' }; a.stationsLeft = 2; a.tickets = [2]; });
  A = rA(res);
  check('ticket done without a station is not marked as a station ticket', A.tickets[0].ok && !A.tickets[0].station);
  check('a station that helps nothing uses no route', A.stations[0].routeId === null, JSON.stringify(A.stations));
  // a station never uses its owner's own route or a free route
  res = end((g, a, b) => { g.claimed = { 0: 'a' }; g.stations = { Q: 'a' }; a.stationsLeft = 2; a.tickets = [1]; });
  check('a free route cannot be used by a station', !rA(res).tickets[0].ok && rA(res).stations[0].routeId === null);
  // longest route: the borrowed route doesn't count. A: R–S (2) + S–T (3) = 5; B: Q–R (1). Station at R borrows Q–R.
  res = end((g, a, b) => { g.claimed = { 1: 'b', 2: 'a', 3: 'a' }; g.stations = { R: 'a' }; a.stationsLeft = 2; a.tickets = [1]; b.stationsLeft = 3; });
  A = rA(res); const B = res.find(r => r.id === 'b');
  check('station completes Q–R through B\'s route', A.tickets[0].ok && A.tickets[0].station && A.stations[0].routeId === 1);
  check('stations ignored for the longest route', A.longest === 5 && B.longest === 1 && A.bonus === 10 && B.bonus === 0, JSON.stringify([A.longest, B.longest]));
  check('borrowed route gives no route points', A.routePts === E.ROUTE_PTS[2] + E.ROUTE_PTS[3] && B.routePts === E.ROUTE_PTS[1]);
  // +4 per unused station, part of the total
  check('+4 per unused station', A.stationsUnused === 2 && A.stationPts === 8 && B.stationsUnused === 3 && B.stationPts === 12);
  check('total = routes + tickets + longest + stations', res.every(r => r.total === r.routePts + r.ticketPts + r.bonus + r.stationPts));
  // stations off: no station fields at all (results identical to before stations existed)
  const g = E.newGame(); E.addPlayer(g, 'a', 'A', 'ta'); E.addPlayer(g, 'b', 'B', 'tb'); g.phase = 'play';
  g.claimed = { 0: 'a' }; g.players[0].tickets = [0]; g.players[1].tickets = [];
  E.finish(g);
  check('stations off: results have no station fields', g.results.every(r => !('stationPts' in r) && !('stations' in r) && r.tickets.every(t => !('station' in t))));
  E.setMap(MAP);
}

// ---------------- bot ----------------
{
  const B = require('../src/bot.js');
  const g = game(); const p = cur(g);
  // cut off one end of one of p's tickets: give every route into it to the other player
  const t = MAP.tickets[p.tickets[0]], other = g.players.find(x => x !== p);
  MAP.routes.filter(r => r.a === t.a || r.b === t.a).forEach(r => g.claimed[r.id] = other.id);
  emptyHand(g, p); give(g, p, 'orange', 1);
  const a = B.next(g, p.id, MAP);
  check('bot builds a station on a cut-off ticket city', a && a.type === 'buildStation' && a.city === t.a && a.color === 'orange', JSON.stringify(a));
  const g2 = game(); const p2 = cur(g2); emptyHand(g2, p2); give(g2, p2, 'orange', 1);
  const a2 = B.next(g2, p2.id, MAP);
  check('bot keeps its stations otherwise', !a2 || a2.type !== 'buildStation', JSON.stringify(a2));
}

// ---------------- sims ----------------
const t0 = Date.now();
const OFF_BASELINE = '5143dd2e4f88a6878f4f5717f91060d665bd33f870645b48b2c24b1e10016bba'; // 320 games, engine before stations
const off = fingerprint(320, { stations: false }), offDefault = fingerprint(40);
check('stations off: 320 games identical to before stations', off.hash === OFF_BASELINE, off.hash);
check('no options given = stations off', offDefault.hash === fingerprint(40, { stations: false }).hash);
const on = fingerprint(320, { stations: true });
let bad = 0, built = 0, unused = 0, saved = 0, routesUsed = 0, players = 0, games = 0;
for (const g of on.games) {
  if (g.phase !== 'over') { bad++; continue; }
  games++;
  if (cards(g) !== 110) bad++;
  const perPlayer = {}; Object.values(g.stations).forEach(pid => perPlayer[pid] = (perPlayer[pid] || 0) + 1);
  for (const r of g.results) {
    const p = g.players.find(x => x.id === r.id); players++;
    const b = perPlayer[r.id] || 0; built += b; unused += r.stationsUnused;
    if (b + p.stationsLeft !== 3 || r.stationsUnused !== p.stationsLeft || r.stationPts !== 4 * p.stationsLeft) bad++;
    if (r.total !== r.routePts + r.ticketPts + r.bonus + r.stationPts) bad++;
    if (r.stations.length !== b) bad++;
    for (const s of r.stations) {
      if (g.stations[s.city] !== r.id) bad++;
      if (s.routeId !== null) { routesUsed++; const rt = MAP.routes[s.routeId]; if (!(rt.a === s.city || rt.b === s.city) || g.claimed[rt.id] === undefined || g.claimed[rt.id] === r.id) bad++; }
    }
    for (const t of r.tickets) { const tk = MAP.tickets[t.id];
      if (t.station) { saved++; if (!t.ok || E.connected(g, r.id, tk.a, tk.b)) bad++; }
      if (t.ok !== E.connected(g, r.id, tk.a, tk.b, r.stations.map(s => s.routeId).filter(x => x !== null))) bad++; }
    if (r.longest !== E.longestPath(g, r.id)) bad++;
  }
}
check('stations on: 320 games finish with consistent stations and scores', games === 320 && bad === 0, { games, bad });
// a stations-on game replays exactly from its record
{
  const { rec, g } = R.simulate('amberline', 4, { seed: 777, strict: true, options: { stations: true } });
  const h = R.replay(JSON.parse(JSON.stringify(rec)));
  check('stations-on record keeps its options', rec.options && rec.options.stations === true);
  check('stations-on game replays exactly', JSON.stringify(h) === JSON.stringify(g));
}
const pp = x => (x / players).toFixed(2);
console.log(`stations sims: off 320 games = baseline ${off.hash === OFF_BASELINE ? '✓' : '✗'}; on ${games} games: per player ${pp(built)} built, ${pp(unused)} unused, ${pp(routesUsed)} routes borrowed, ${pp(saved)} tickets saved (${Date.now() - t0} ms)`);
console.log(fails ? `\n${fails} station check(s) FAILED` : 'station checks passed');
process.exit(fails ? 1 : 0);
