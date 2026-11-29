// Generates the original "Amber Line" map: Baltic-centred, own city & route layout.
const fs = require('fs');

const cities = {
  OSL: ['Oslo', 59.91, 10.75], GOT: ['Göteborg', 57.71, 11.97], CPH: ['København', 55.68, 12.57],
  HAM: ['Hamburg', 53.55, 9.99], BER: ['Berlin', 52.52, 13.40], SZC: ['Szczecin', 53.43, 14.55],
  POZ: ['Poznań', 52.41, 16.93], WAW: ['Warszawa', 52.23, 21.01], LUB: ['Lublin', 51.25, 22.57],
  GDA: ['Gdańsk', 54.35, 18.65], KGD: ['Königsberg', 54.71, 20.51], BIA: ['Białystok', 53.13, 23.16],
  BRE: ['Brest', 52.09, 23.69], MIN: ['Minsk', 53.90, 27.57], VIT: ['Vitebsk', 55.19, 30.20],
  SMO: ['Smolensk', 54.78, 32.05], VNO: ['Vilnius', 54.69, 25.28], KUN: ['Kaunas', 54.90, 23.90],
  KLJ: ['Klaipėda', 55.71, 21.13], SQQ: ['Šiauliai', 55.93, 23.31], LPX: ['Liepāja', 56.51, 21.01],
  VNT: ['Ventspils', 57.39, 21.56], JUR: ['Jūrmala', 56.97, 23.77], RIX: ['Rīga', 56.95, 24.11],
  VAL: ['Valmiera', 57.54, 25.43], DGP: ['Daugavpils', 55.87, 26.54], REZ: ['Rēzekne', 56.51, 27.33],
  PSK: ['Pskov', 57.82, 28.33], NOV: ['Novgorod', 58.52, 31.27], LED: ['St. Petersburg', 59.94, 30.31],
  NAR: ['Narva', 59.38, 28.19], TAY: ['Tartu', 58.38, 26.72], PRN: ['Pärnu', 58.39, 24.50],
  TLL: ['Tallinn', 59.44, 24.75], HEL: ['Helsinki', 60.17, 24.94], TKU: ['Turku', 60.45, 22.27],
  TMP: ['Tampere', 61.50, 23.76], MHQ: ['Mariehamn', 60.10, 19.94], STO: ['Stockholm', 59.33, 18.07],
  VBY: ['Visby', 57.64, 18.29], JEL: ['Jelgava', 56.65, 23.72],
  VYB: ['Vyborg', 60.71, 28.75],
};

// [a, b, double?, sea?]
const edges = [
  ['OSL','GOT'],['OSL','STO'],['GOT','STO'],['GOT','CPH'],['CPH','HAM'],['CPH','BER',0,1],['CPH','STO'],
  ['HAM','BER',1],['HAM','SZC'],['BER','SZC'],['BER','POZ',1],['SZC','POZ'],['SZC','GDA'],
  ['POZ','WAW',1],['POZ','GDA'],['GDA','WAW'],['GDA','KGD'],['WAW','BIA'],['WAW','LUB'],['WAW','BRE'],
  ['LUB','BRE'],['BRE','BIA'],['BRE','MIN'],['KGD','KLJ'],['KGD','KUN'],['KGD','BIA'],['BIA','VNO'],
  ['BIA','KUN'],['KUN','VNO',1],['KUN','SQQ'],['KUN','KLJ'],['KLJ','LPX'],['KLJ','SQQ'],['SQQ','JEL'],
  ['JEL','RIX',1],['JEL','JUR'],['SQQ','LPX'],['LPX','VNT'],['VNT','JUR'],['JUR','RIX'],['VNT','VBY',0,1],
  ['VBY','STO',0,1],['VBY','GDA',0,1],['RIX','VAL',1],['RIX','DGP'],['RIX','PRN'],['VAL','TAY'],['VAL','PRN'],
  ['PRN','TLL'],['TLL','TAY'],['TLL','NAR'],['TLL','HEL',1,1],['TAY','NAR'],['TAY','PSK'],['NAR','LED'],
  ['PSK','NOV'],['NOV','LED'],['PSK','REZ'],['REZ','DGP'],['REZ','VAL'],['REZ','VIT'],['DGP','VNO'],
  ['DGP','VIT'],['VNO','MIN',1],['MIN','VIT'],['MIN','SMO'],['VIT','SMO'],['NOV','VIT'],['HEL','LED',1],
  ['HEL','TMP'],['HEL','TKU'],['TKU','TMP'],['TKU','MHQ',0,1],['MHQ','STO',0,1],
  // Tampere reaches St. Petersburg via Vyborg, so it doesn't run alongside the Helsinki double lanes
  ['TMP','VYB'],['VYB','LED'],['DGP','KUN'],
  ['JEL','DGP'],
];

// Coastline / sea polygons (lon, lat), approximate & stylised
const sea = [
 [[9.0,58.8],[10.3,59.0],[10.6,59.75],[10.9,59.2],[11.2,58.9],[11.6,58.2],[11.85,57.65],[12.3,57.0],[12.8,56.5],[12.65,56.2],[12.75,55.9],[12.95,55.6],[13.2,55.35],[14.2,55.38],[14.4,55.7],[14.8,56.1],[15.9,56.1],[16.5,56.6],[16.6,57.3],[16.7,57.9],[17.0,58.6],[18.0,59.0],[18.35,59.3],[18.8,59.9],[18.4,60.4],[17.3,60.7],[17.15,61.5],[17.3,62.2],[21.5,62.2],[21.45,61.5],[21.35,60.9],[21.7,60.5],[22.2,60.35],[22.9,59.85],[24.0,60.05],[24.95,60.1],[26.0,60.35],[27.0,60.45],[28.5,60.55],[29.5,60.15],[30.25,59.92],[29.0,59.88],[28.0,59.47],[27.0,59.43],[25.5,59.55],[24.75,59.45],[23.5,59.2],[23.45,58.8],[23.6,58.55],[24.5,58.32],[24.4,57.9],[24.35,57.3],[24.11,57.02],[23.78,57.0],[23.3,57.1],[22.6,57.55],[22.6,57.75],[21.9,57.58],[21.56,57.42],[21.1,57.0],[20.98,56.5],[21.05,56.0],[21.1,55.7],[20.95,55.3],[20.5,54.98],[19.9,54.9],[19.6,54.45],[18.7,54.4],[18.6,54.75],[17.0,54.75],[16.0,54.3],[14.6,53.95],[13.8,54.1],[13.4,54.6],[12.5,54.45],[11.0,54.0],[10.85,54.3],[10.2,54.4],[9.95,54.85],[10.3,55.6],[10.2,56.15],[10.6,56.5],[10.3,57.0],[10.6,57.72],[9.9,57.55],[9.5,57.15],[9.0,57.1]],
];
const islands = [
 [[11.1,55.7],[11.9,56.05],[12.55,56.05],[12.6,55.65],[12.35,55.25],[11.8,55.0],[11.2,55.2]], // Zealand
 [[9.85,55.5],[10.5,55.6],[10.8,55.3],[10.6,55.05],[10.0,55.1]], // Funen
 [[11.0,54.9],[11.9,54.9],[12.1,54.7],[11.2,54.65]], // Lolland
 [[18.15,57.45],[18.3,57.9],[19.1,57.95],[18.9,57.3],[18.3,56.9]], // Gotland
 [[16.4,56.2],[16.95,57.35],[17.1,57.3],[16.5,56.2]], // Öland
 [[19.55,60.0],[19.65,60.4],[20.3,60.4],[20.3,59.98]], // Åland
 [[21.8,58.3],[22.2,58.6],[23.3,58.55],[22.9,58.2],[22.3,57.95]], // Saaremaa
 [[22.0,58.9],[22.6,59.1],[23.0,58.85],[22.5,58.7]], // Hiiumaa
 [[14.6,55.1],[15.15,55.3],[15.1,55.0]], // Bornholm
];
const lakes = [
 [[27.2,59.0],[27.9,58.95],[28.0,58.3],[27.75,57.85],[27.35,57.9],[27.5,58.4]], // Peipus
 [[30.4,60.0],[31.0,61.0],[32.4,61.3],[33.0,60.6],[32.0,60.0],[31.0,59.9]], // Ladoga
];

// projection: equirectangular + Baltic fisheye centred near Rīga
const C = [24.6, 57.0];
const k = Math.cos(57 * Math.PI / 180);
function raw(lon, lat) { return [(lon - C[0]) * k * 111, (C[1] - lat) * 111]; }
const R = 1100, P = 0.68;
function proj(lon, lat) {
  const [x, y] = raw(lon, lat);
  const d = Math.hypot(x, y) || 1e-6;
  const d2 = R * Math.pow(d / R, P);
  return [x / d * d2, y / d * d2];
}
const pts = {};
for (const [id, [n, lat, lon]] of Object.entries(cities)) pts[id] = proj(lon, lat);
let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
for (const [x, y] of Object.values(pts)) { minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y); }
const pad = 70;
const ox = -minX + pad, oy = -minY + pad;
const W = Math.round(maxX - minX + 2 * pad), H = Math.round(maxY - minY + 2 * pad);
const tr = ([x, y]) => [+(x + ox).toFixed(1), +(y + oy).toFixed(1)];
const outCities = {};
for (const id in pts) outCities[id] = { name: cities[id][0], x: tr(pts[id])[0], y: tr(pts[id])[1] };

// city spacing check
const ids = Object.keys(outCities);
for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
  const a = outCities[ids[i]], b = outCities[ids[j]];
  const d = Math.hypot(a.x - b.x, a.y - b.y);
  if (d < 55) console.log('close', ids[i], ids[j], d.toFixed(0));
}

// route-angle check: routes leaving a city at nearly the same angle overlap and are hard to count
for (const id of ids) {
  const dirs = edges.filter(e => e[0] === id || e[1] === id).map(e => { const o = outCities[e[0] === id ? e[1] : e[0]]; const c = outCities[id];
    return [e[0] === id ? e[1] : e[0], Math.atan2(o.y - c.y, o.x - c.x) * 180 / Math.PI]; });
  for (let i = 0; i < dirs.length; i++) for (let j = i + 1; j < dirs.length; j++) {
    let d = Math.abs(dirs[i][1] - dirs[j][1]); if (d > 180) d = 360 - d;
    if (d < 20) console.log('tight angle at', id, dirs[i][0], dirs[j][0], d.toFixed(0) + '°');
  }
}

const SEG = 62;
const routes = [];
let rid = 0;
for (const [a, b, dbl, seaR] of edges) {
  const A = outCities[a], B = outCities[b];
  const d = Math.hypot(A.x - B.x, A.y - B.y);
  let len = Math.max(1, Math.min(6, Math.round((d - 30) / SEG)));
  const lanes = dbl ? 2 : 1;
  const twinIds = [];
  for (let l = 0; l < lanes; l++) {
    routes.push({ id: rid, a, b, len, color: null, lane: lanes === 2 ? (l === 0 ? -1 : 1) : 0, twin: null, sea: !!seaR });
    twinIds.push(rid++);
  }
  if (lanes === 2) { routes[twinIds[0]].twin = twinIds[1]; routes[twinIds[1]].twin = twinIds[0]; }
}

// deterministic rng
let s = 20261129;
const rnd = () => ((s = (s * 1103515245 + 12345) & 0x7fffffff) / 0x7fffffff);
const COLORS = ['red', 'orange', 'yellow', 'green', 'blue', 'purple', 'black', 'white'];
const total = routes.reduce((t, r) => t + r.len, 0);
// sea routes gray; then choose more grays to reach ~27%
let grayLen = 0;
routes.forEach(r => { if (r.sea && r.twin === null) { r.color = 'gray'; grayLen += r.len; } });
const order = routes.map(r => r.id).sort(() => rnd() - 0.5);
for (const id of order) {
  const r = routes[id];
  if (r.color || r.twin !== null) continue;
  if (grayLen < total * 0.25 && r.len <= 3 && rnd() < 0.5) { r.color = 'gray'; grayLen += r.len; }
}
const colorLen = Object.fromEntries(COLORS.map(c => [c, 0]));
// assign longest first to least-used colour, avoiding same colour at a shared city where possible & twin clash
const rest = routes.filter(r => !r.color).sort((x, y) => y.len - x.len || rnd() - 0.5);
for (const r of rest) {
  const neigh = new Set(routes.filter(o => o.color && o.id !== r.id && (o.a === r.a || o.b === r.a || o.a === r.b || o.b === r.b)).map(o => o.color));
  const twinColor = r.twin !== null ? routes[r.twin].color : null;
  const cand = COLORS.filter(c => c !== twinColor).sort((x, y) => (colorLen[x] + (neigh.has(x) ? 4 : 0)) - (colorLen[y] + (neigh.has(y) ? 4 : 0)) || rnd() - 0.5);
  r.color = cand[0]; colorLen[r.color] += r.len;
}
console.log('routes', routes.length, 'total len', total, 'gray', grayLen, (grayLen / total * 100).toFixed(0) + '%');
console.log(colorLen);
const lenHist = {}; routes.forEach(r => lenHist[r.len] = (lenHist[r.len] || 0) + 1); console.log('len hist', lenHist);

// shortest paths (by train length) for tickets
const adj = {}; ids.forEach(i => adj[i] = []);
routes.forEach(r => { adj[r.a].push([r.b, r.len]); adj[r.b].push([r.a, r.len]); });
function dijkstra(src) {
  const dist = Object.fromEntries(ids.map(i => [i, Infinity])); dist[src] = 0;
  const done = new Set();
  while (done.size < ids.length) {
    let u = null; for (const i of ids) if (!done.has(i) && (u === null || dist[i] < dist[u])) u = i;
    if (dist[u] === Infinity) break; done.add(u);
    for (const [v, w] of adj[u]) if (dist[u] + w < dist[v]) dist[v] = dist[u] + w;
  }
  return dist;
}
const D = {}; ids.forEach(i => D[i] = dijkstra(i));
ids.forEach(i => ids.forEach(j => { if (D[i][j] === Infinity) console.log('DISCONNECTED', i, j); }));
// pick tickets: 34 regular (5..13), 6 long (17+). spread endpoints.
const pairs = [];
for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) pairs.push([ids[i], ids[j], D[ids[i]][ids[j]]]);
const use = Object.fromEntries(ids.map(i => [i, 0]));
function pick(filter, n, maxUse) {
  const out = [];
  const pool = pairs.filter(filter).map(p => [p, rnd()]).sort((x, y) => x[1] - y[1]).map(x => x[0]);
  while (out.length < n) {
    const avail = pool.filter(p => !out.includes(p) && use[p[0]] < maxUse && use[p[1]] < maxUse);
    if (!avail.length) break;
    avail.sort((x, y) => (use[x[0]] + use[x[1]]) - (use[y[0]] + use[y[1]]));
    const p = avail[0];
    out.push(p); use[p[0]]++; use[p[1]]++;
  }
  return out;
}
const longT = pick(p => p[2] >= 18 && p[2] <= 24, 6, 1);
const regT = pick(p => p[2] >= 5 && p[2] <= 13, 34, 3);
const tickets = [...regT, ...longT].map((p, i) => ({ id: i, a: p[0], b: p[1], pts: p[2], long: p[2] >= 18 }));
console.log('unused cities', ids.filter(i => use[i] === 0));

// ---- map balance additions (2026-11-29, from the chokepoint analysis in tests/test.js) ----
// Appended AFTER the colour assignment and the ticket picking above, so every existing route keeps its id
// and colour and every ticket stays the same. New routes get fixed colours. Ticket points are then
// recomputed on the full graph (shortest paths change).
const routeLen = (a, b) => { const A = outCities[a], B = outCities[b]; return Math.max(1, Math.min(6, Math.round((Math.hypot(A.x - B.x, A.y - B.y) - 30) / SEG))); };
const EXTRA = [
  // Stockholm–Tallinn sea route: Stockholm→Turku with Mariehamn blocked was a 21-train detour
  { a: 'STO', b: 'TLL', color: 'gray', sea: true },
  // Gdańsk–Königsberg becomes a double route (second lane): 8 tickets depended on the single 1-train lane.
  // Blue: not the twin's yellow, not used at Gdańsk or Königsberg, least-used free colour.
  { twinOf: ['GDA', 'KGD'], color: 'blue' },
];
for (const x of EXTRA) {
  if (x.twinOf) {
    const [a, b] = x.twinOf, base = routes.find(r => r.a === a && r.b === b && r.twin === null);
    if (!base) throw new Error('no single route ' + a + '-' + b);
    if (base.color === x.color) throw new Error('twin colour clash ' + a + '-' + b);
    const r = { id: rid++, a, b, len: base.len, color: x.color, lane: 1, twin: base.id, sea: base.sea };
    base.lane = -1; base.twin = r.id; routes.push(r);
  } else {
    if (routes.some(r => (r.a === x.a && r.b === x.b) || (r.a === x.b && r.b === x.a))) throw new Error('route exists ' + x.a + '-' + x.b);
    routes.push({ id: rid++, a: x.a, b: x.b, len: routeLen(x.a, x.b), color: x.color, lane: 0, twin: null, sea: !!x.sea });
  }
  const r = routes[routes.length - 1];
  console.log('added route', r.id, r.a + '-' + r.b, 'len', r.len, r.color, r.twin !== null ? '(second lane of ' + r.twin + ')' : '');
}
// recompute ticket points on the full graph
ids.forEach(i => adj[i] = []);
routes.forEach(r => { adj[r.a].push([r.b, r.len]); adj[r.b].push([r.a, r.len]); });
ids.forEach(i => D[i] = dijkstra(i));
tickets.forEach(t => { const p = D[t.a][t.b]; if (p !== t.pts) console.log('ticket', t.id, t.a + '-' + t.b, t.pts, '→', p); t.pts = p; });
console.log('routes', routes.length, 'tickets', tickets.length, tickets.map(t => t.pts).sort((a, b) => a - b).join(','));

// ---- display nudges (2026-11-29): Rīga, Jūrmala and Jelgava sat so close that their short routes overlapped
// as click targets (a misclick claimed Jūrmala–Jelgava instead of Rīga–Jelgava). Applied last, so route
// lengths, colours and tickets (all computed above) stay exactly the same; only where the cities are drawn moves.
const NUDGE = { JUR: [-29, -11], RIX: [10, -2], JEL: [-9, 14] };
for (const id in NUDGE) { outCities[id].x = +(outCities[id].x + NUDGE[id][0]).toFixed(1); outCities[id].y = +(outCities[id].y + NUDGE[id][1]).toFixed(1); }

const polys = (arr) => arr.map(poly => poly.map(([lon, lat]) => tr(proj(lon, lat))));
const map = { W, H, cities: outCities, routes, tickets, sea: polys(sea), islands: polys(islands), lakes: polys(lakes) };
fs.writeFileSync(__dirname + '/map.json', JSON.stringify(map));
console.log('W,H', W, H);
