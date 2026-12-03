const E = require('../src/engine.js'); const MAP = require('../src/map.json'); E.setMap(MAP);
let games=0, errors=0, turnsTot=0, scores=[], early=0, bad=0;
for (let n=0;n<600;n++){
  const N=2+(n%4); const g=E.newGame();
  for(let i=0;i<N;i++) E.addPlayer(g,'p'+i,'Bot'+i,'t'+i);
  E.start(g);
  g.players.forEach(p=>E.act(g,p.id,{type:'keepTickets',ids:p.pending.slice(0,2+(Math.random()<.5?1:0))}));
  let turns=0;
  while(g.phase==='play' && turns<3000){
    const p=g.players[g.turn]; turns++;
    try{
      if(p.pending){E.act(g,p.id,{type:'keepTickets',ids:[p.pending[0]]});continue;}
      // claim something useful-ish: any claimable route with payment, prefer ticket-related
      const opts=[];
      if(g.drawn===0) for(const r of MAP.routes){ if(E.routeBlocked(g,r,p)) continue; const po=E.payOptions(p,r); if(po.length) opts.push([r,po[0]]); }
      if(opts.length && Math.random()<0.6){ opts.sort((a,b)=>b[0].len-a[0].len); const [r,po]=opts[0]; E.act(g,p.id,{type:'claim',routeId:r.id,color:po.key}); continue; }
      if(g.drawn===0 && Math.random()<0.03 && g.ticketCount!==0 && g.ticketDeck.length){E.act(g,p.id,{type:'drawTickets'});continue;}
      const slots=g.faceUp.map((c,i)=>[c,i]).filter(([c])=>c && !(c==='loco'&&g.drawn>0));
      if(slots.length && Math.random()<0.5){E.act(g,p.id,{type:'drawFaceUp',slot:slots[Math.floor(Math.random()*slots.length)][1]});continue;}
      if(g.deck.length+g.discard.length){E.act(g,p.id,{type:'drawDeck'});continue;}
      if(slots.length){E.act(g,p.id,{type:'drawFaceUp',slot:slots[0][1]});continue;}
      if(opts.length){const [r,po]=opts[0]; E.act(g,p.id,{type:'claim',routeId:r.id,color:po.key}); continue;}
      E.act(g,p.id,{type:'pass'});
    }catch(e){errors++; if(errors<8) console.log('ERR',e.message, g.drawn); if(g.drawn>0){ /*stuck mid-draw*/ try{E.act(g,p.id,{type:'pass'})}catch(e2){} } }
  }
  if(g.phase!=='over'){ early++; continue;}
  games++; turnsTot+=turns; scores.push(g.results[0].total);
  // invariants
  const cards = g.deck.length+g.discard.length+g.faceUp.filter(Boolean).length+g.players.reduce((s,p)=>s+Object.values(p.hand).reduce((a,b)=>a+b,0),0);
  if(cards!==110){ bad++; console.log('CARD COUNT',cards); }
  const v=E.view(g,'p0'); JSON.stringify(v);
}
console.log({games, early, errors, avgTurns:(turnsTot/games).toFixed(0), avgWin:(scores.reduce((a,b)=>a+b,0)/games).toFixed(0)});
// hidden info check
const g=E.newGame(); E.addPlayer(g,'a','A');E.addPlayer(g,'b','B');E.start(g);
const v=E.view(g,'a'); const hid=v.players.find(p=>p.id==='b').hand===null, vis=!!v.players.find(p=>p.id==='a').pending; console.log('other hand hidden:', hid, 'own pending visible:', vis); if(!hid||!vis) bad++;
// rematch: same online players, same ids/tokens, fresh lobby state; offline players dropped
{
  const g=E.newGame(); ['host','a','b'].forEach(id=>E.addPlayer(g,id,id.toUpperCase(),'tok-'+id)); E.start(g);
  g.players.forEach(p=>E.act(g,p.id,{type:'keepTickets',ids:p.pending.slice(0,2)}));
  let threw=false; try{E.rematch(g);}catch(e){threw=true;}
  g.phase='over'; g.players.find(p=>p.id==='b').online=false; E.rematch(g);
  const ok = threw && g.phase==='lobby' && g.players.map(p=>p.id).sort().join()==='a,host' && g.players.every(p=>p.token==='tok-'+p.id && p.tickets.length===0 && p.trains===45 && p.score===0)
    && Object.keys(g.claimed).length===0 && g.results===null && g.deck.length===0;
  E.start(g); console.log('rematch ok:', ok && g.phase==='setup'); if(!(ok && g.phase==='setup')) bad++;
}
// ---------------- map chokepoints ----------------
// Cut each route (one lane; the other lane of a double stays open, as in 4–5 player games) and measure, for every
// ticket, how many extra trains its shortest connection needs. Printed so map edits show their effect.
function chokepoints(map, cut) {
  const ids = Object.keys(map.cities), adj = {}; ids.forEach(i => adj[i] = []);
  map.routes.forEach(r => { if (cut && cut.includes(r.id)) return; adj[r.a].push([r.b, r.len]); adj[r.b].push([r.a, r.len]); });
  const dist = src => { const d = Object.fromEntries(ids.map(i => [i, Infinity])), done = new Set(); d[src] = 0;
    while (done.size < ids.length) { let u = null; for (const i of ids) if (!done.has(i) && (u === null || d[i] < d[u])) u = i; if (d[u] === Infinity) break; done.add(u); for (const [v, w] of adj[u]) if (d[u] + w < d[v]) d[v] = d[u] + w; }
    return d; };
  const cache = {}; return t => { cache[t.a] = cache[t.a] || dist(t.a); return cache[t.a][t.b]; };
}
const base = chokepoints(MAP);
const choke = MAP.routes.map(r => {
  const f = chokepoints(MAP, [r.id]); let n = 0, extra = 0, worst = 0, cutOff = 0;
  MAP.tickets.forEach(t => { const d = f(t) - base(t); if (d > 0) { n++; if (d === Infinity) cutOff++; else { extra += d; worst = Math.max(worst, d); } } });
  return { r, n, extra, worst, cutOff };
}).filter(x => x.n).sort((a, b) => b.n - a.n || b.extra - a.extra);
console.log('top 5 chokepoints (route cut → tickets affected, extra trains in total / worst ticket):');
choke.slice(0, 5).forEach(x => console.log(`  ${MAP.cities[x.r.a].name}–${MAP.cities[x.r.b].name} (${x.r.len}, ${x.r.color}${x.r.twin !== null ? ', one lane of a double' : ''}): ${x.n} tickets, +${x.extra} trains, worst +${x.worst}${x.cutOff ? ', ' + x.cutOff + ' cut off!' : ''}`));
if (choke.some(x => x.cutOff)) { bad++; console.log('A single route cut disconnects a ticket'); }
// With the Stations option, a player blocked at a chokepoint can build a station at either end and use the blocking
// route itself at the end of the game: no detour (0 extra trains) for the price of one station (−4 points, 1–3 cards).
// Worth it when the detour costs more than that. Two cuts at the same city show where one station is not enough.
{
  const top = choke.slice(0, 5);
  console.log('with stations (lobby option): a station at either end lets a blocked player use the route anyway:');
  top.forEach(x => {
    const ab = MAP.cities[x.r.a].name, bb = MAP.cities[x.r.b].name;
    const big = MAP.tickets.filter(t => { const d = chokepoints(MAP, [x.r.id])(t) - base(t); return d >= 3; }).length;
    console.log(`  ${ab}–${bb}: ${x.n} tickets +${x.extra} trains (worst +${x.worst}) → 0 extra with 1 station in ${ab} or ${bb}; ${big} ticket(s) lose 3+ trains without one`);
  });
  // the same city cut twice (both its top routes taken): one station only borrows one of them
  const pairs = [];
  for (let i = 0; i < choke.length; i++) for (let j = i + 1; j < Math.min(choke.length, 15); j++) {
    const a = choke[i].r, b = choke[j].r, shared = [a.a, a.b].find(c => c === b.a || c === b.b);
    if (!shared || a.twin === b.id) continue;
    const f2 = chokepoints(MAP, [a.id, b.id]), fa = chokepoints(MAP, [a.id]), fb = chokepoints(MAP, [b.id]);
    let n = 0, extra = 0, left = 0;
    MAP.tickets.forEach(t => { const d = f2(t) - base(t); if (d > 0) { n++; extra += d === Infinity ? 99 : d; left += Math.min(fa(t), fb(t)) - base(t); } });
    if (n) pairs.push({ a, b, shared, n, extra, left });
  }
  pairs.sort((x, y) => y.extra - x.extra).slice(0, 3).forEach(p => console.log(`  both ${MAP.cities[p.a.a].name}–${MAP.cities[p.a.b].name} and ${MAP.cities[p.b.a].name}–${MAP.cities[p.b.b].name} cut: ${p.n} tickets +${p.extra} trains → +${p.left} with 1 station in ${MAP.cities[p.shared].name} (each ticket borrowing its better route), 0 with 2 stations`));
}
// city labels must not cover dots or each other (LABEL offsets in src/app.html)
const labelIssues = require('./labels.js').labelProblems(MAP);
if (labelIssues.length) { bad++; console.log('LABELS:', labelIssues.join('; ')); } else console.log('labels: no overlaps');
// exit code for npm test
if(errors||early||bad){ console.log('FAILED', {errors, early, bad}); process.exit(1); }
