// Simple Amber Line bot (node): used for replay tests and the analysis baseline (tools/analyze.js).
// AmberBot.next(g, pid, MAP) returns one legal action for pid, or null if pid has nothing to do.
const E = require('./engine.js');
const COLORS = E.COLORS;

// a route of another player that one of our stations lets us use at the end (approximation: any such route counts)
const viaStation = (g, p, r) => !!g.stations && g.claimed[r.id] !== undefined && g.claimed[r.id] !== p.id && (g.stations[r.a] === p.id || g.stations[r.b] === p.id);
// routes on the cheapest path for each unfinished ticket, using free routes and our own (and, with stations, routes our stations reach)
function wanted(g, p, MAP) {
  const ids = Object.keys(MAP.cities), out = new Set();
  for (const tid of p.tickets) {
    const t = MAP.tickets[tid];
    if (E.connected(g, p.id, t.a, t.b)) continue;
    const dist = {}, prev = {}; ids.forEach(i => dist[i] = Infinity); dist[t.a] = 0;
    const done = new Set();
    while (done.size < ids.length) {
      let u = null; for (const i of ids) if (!done.has(i) && (u === null || dist[i] < dist[u])) u = i;
      if (u === null || dist[u] === Infinity || u === t.b) break; done.add(u);
      for (const r of MAP.routes) {
        if (r.a !== u && r.b !== u) continue;
        const mine = g.claimed[r.id] === p.id || viaStation(g, p, r); if (!mine && E.routeBlocked(g, r, p)) continue;
        const v = r.a === u ? r.b : r.a, w = mine ? 0 : r.len;
        if (dist[u] + w < dist[v]) { dist[v] = dist[u] + w; prev[v] = r; }
      }
    }
    for (let v = t.b; prev[v]; v = prev[v].a === v ? prev[v].b : prev[v].a) if (g.claimed[prev[v].id] !== p.id && !viaStation(g, p, prev[v])) out.add(prev[v].id);
  }
  return [...out].map(id => MAP.routes[id]);
}

// Stations: build one only when a ticket city we still need is cut off (every route into it is taken by others or
// closed); otherwise keep them for the +4 each at the end. Returns a buildStation action or null.
function stationMove(g, p, MAP) {
  if (!E.stationsOn(g) || g.drawn !== 0 || !(p.stationsLeft > 0)) return null;
  const opts = E.stationOptions(p).sort((a, b) => a.loco - b.loco || b.n - a.n);
  if (!opts.length) return null;
  const cutOff = c => { const rs = MAP.routes.filter(r => r.a === c || r.b === c);
    return rs.some(r => g.claimed[r.id] !== undefined && g.claimed[r.id] !== p.id) &&
      !rs.some(r => g.claimed[r.id] === p.id || (g.claimed[r.id] === undefined && !(E.routeBlocked(g, r, p) || '').match(/claimed|double/))); };
  for (const tid of p.tickets) {
    const t = MAP.tickets[tid];
    if (E.connected(g, p.id, t.a, t.b)) continue;
    for (const c of [t.a, t.b]) if (g.stations[c] === undefined && cutOff(c)) return { type: 'buildStation', city: c, color: opts[0].key };
  }
  return null;
}

function next(g, pid, MAP) {
  const p = g.players.find(q => q.id === pid);
  if (g.phase === 'over' || g.phase === 'lobby') return null;
  if (p.pending) {
    const byPts = p.pending.slice().sort((a, b) => MAP.tickets[a].pts - MAP.tickets[b].pts);
    if (g.phase === 'setup') return { type: 'keepTickets', ids: byPts.slice(0, 2) };
    if (g.players[g.turn].id !== pid) return null;
    return { type: 'keepTickets', ids: byPts.slice(0, 1) };
  }
  if (g.phase !== 'play' || g.players[g.turn].id !== pid) return null;
  const sm = stationMove(g, p, MAP); if (sm) return sm;
  const want = wanted(g, p, MAP);
  if (g.drawn === 0) {
    const claimable = MAP.routes.filter(r => !E.routeBlocked(g, r, p) && r.len <= p.trains && E.payOptions(p, r).length);
    const good = claimable.filter(r => want.includes(r)).sort((a, b) => b.len - a.len);
    const pick = good[0] || (!want.length && claimable.sort((a, b) => b.len - a.len)[0]) || (p.trains < 12 && claimable[0]);
    if (pick) return { type: 'claim', routeId: pick.id, color: E.payOptions(p, pick)[0].key };
    if (!want.length && g.ticketDeck.length && p.trains > 15 && Math.random() < 0.5) return { type: 'drawTickets' };
  }
  const need = new Set(); want.forEach(r => r.color === 'gray' ? COLORS.forEach(c => need.add(c)) : need.add(r.color));
  const slot = g.faceUp.findIndex(c => c && c !== 'loco' && need.has(c));
  if (slot >= 0) return { type: 'drawFaceUp', slot };
  if (g.deck.length + g.discard.length) return { type: 'drawDeck' };
  const any = g.faceUp.findIndex(c => c && !(c === 'loco' && g.drawn > 0));
  if (any >= 0) return { type: 'drawFaceUp', slot: any };
  return { type: 'pass' };
}
// who must act: everyone with pending setup tickets, else the current player
function actors(g) {
  if (g.phase === 'setup') return g.players.filter(p => p.pending).map(p => p.id);
  if (g.phase === 'play') return [g.players[g.turn].id];
  return [];
}
module.exports = { next, actors, wanted, stationMove };
