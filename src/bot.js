// Simple Amber Line bot (node): used for replay tests and the analysis baseline (tools/analyze.js).
// AmberBot.next(g, pid, MAP) returns one legal action for pid, or null if pid has nothing to do.
const E = require('./engine.js');
const COLORS = E.COLORS;

// routes on the cheapest path for each unfinished ticket, using free routes and our own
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
        const mine = g.claimed[r.id] === p.id; if (!mine && E.routeBlocked(g, r, p)) continue;
        const v = r.a === u ? r.b : r.a, w = mine ? 0 : r.len;
        if (dist[u] + w < dist[v]) { dist[v] = dist[u] + w; prev[v] = r; }
      }
    }
    for (let v = t.b; prev[v]; v = prev[v].a === v ? prev[v].b : prev[v].a) if (g.claimed[prev[v].id] !== p.id) out.add(prev[v].id);
  }
  return [...out].map(id => MAP.routes[id]);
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
module.exports = { next, actors, wanted };
