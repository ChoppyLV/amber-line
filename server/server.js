// Self-hosted server for the board games listed in games.json: serves the pages and relays game messages over WebSocket.
// No third-party services: players only talk to this server.
//
//   npm install --omit=dev
//   PORT=8080 node server/server.js
//
// Then everyone opens http://<server>:8080/ (or https://your-domain/ behind a TLS proxy).
// The game logic still runs in the host's browser; this server only forwards messages
// between the host and the other players of a room.
'use strict';
const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');
const { games, urlOf, pageOf } = require('../shared/games.js');

const PORT = process.env.PORT != null && process.env.PORT !== '' ? +process.env.PORT : 8080; // PORT=0 = any free port (tests)
const HOST = process.env.HOST || '0.0.0.0';
const ROOT = path.join(__dirname, '..');
// Same URL layout as GitHub Pages, so the pages' relative links work unchanged.
// The games come from games.json (one entry per game). Only these pages are served; everything else is 404.
const PAGES = { '/home/': 'home/index.html' };           // game picker (reads /games.json)
const REDIRECTS = { '/home': '/home/', '/stats': '/stats/' };
for (const g of games) {
  PAGES[urlOf(g)] = pageOf(g);
  if (g.folder) REDIRECTS['/' + g.folder] = urlOf(g); else PAGES['/index.html'] = pageOf(g);
}
// Prefixes are validated in shared/games.js ([a-z0-9]+-vN-), so they need no regex escaping.
const ROOM_RE = new RegExp('^(' + games.map(g => g.prefix).join('|') + ')[A-Z0-9]{4}$');
const GAMES_JSON = JSON.stringify(games);

// ---- game records: the host's page POSTs one at the end of each game ----
// Saved as files in server/records/ (or $RECORDS_DIR). Never served over HTTP: copy them off the machine
// (scp/rsync) and analyse them with `npm run analyze -- server/records/*.json`.
const { checkRecord } = require('../shared/records.js');
const RECORDS_DIR = process.env.RECORDS_DIR || path.join(__dirname, 'records');
const MAX_RECORD = 1024 * 1024;        // a long 6-player game is ~100 KB
const MAX_RECORDS_PER_HOUR = 30;        // per IP
const MAX_RECORD_FILES = 20000;
const recHits = new Map();              // ip -> [timestamps]

// ---- player stats and ratings (server/stats.js), computed from the records on request, cached until they change ----
// server/aliases.json ({"Choppy": "Pāvels"}) is read on every request and never served.
const STATS = require('./stats.js');
const ALIASES_FILE = process.env.ALIASES_FILE || path.join(__dirname, 'aliases.json');
const aliasText = () => { try { return fs.readFileSync(ALIASES_FILE, 'utf8'); } catch (e) { return ''; } };
const currentStats = () => STATS.getStats(RECORDS_DIR, aliasText());
function serveStats(req, res, url) {
  const html = (code, body) => { res.writeHead(code, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' }); res.end(body); };
  try {
    if (url === '/stats/') return html(200, STATS.renderIndex(currentStats()));
    if (url === '/stats/api.json') { res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache' }); return res.end(JSON.stringify(STATS.toJSON(currentStats()))); }
    const m = /^\/stats\/player\/([^/]+)(\/?)$/.exec(url);
    if (m) {
      if (!m[2]) { res.writeHead(301, { Location: url + '/' }); return res.end(); }
      let name; try { name = decodeURIComponent(m[1]); } catch (e) { return html(400, 'bad name'); }
      const page = STATS.renderPlayer(currentStats(), name, aliasText());
      return page ? html(200, page) : html(404, STATS.renderMissing(name));
    }
  } catch (e) { console.error('stats failed:', e); return html(500, 'Could not compute the stats.'); }
  res.writeHead(404); res.end('not found');
}
// after a record is saved: the rating changes it made, for the results screen ({rated, changes: {playerId: {name, before, after}}})
function ratingReply(r) {
  try { const c = STATS.changesFor(currentStats(), r.id); return c ? { rated: c.rated, reason: c.reason, changes: c.changes } : { rated: false, reason: 'not counted' }; }
  catch (e) { console.error('stats after save failed:', e); return { rated: false, reason: 'error' }; }
}
function saveRecord(req, res) {
  const reply = (code, msg) => { if (!res.headersSent) { res.writeHead(code, { 'Content-Type': 'text/plain' }); res.end(msg + '\n'); } };
  if (!/^application\/json\b/.test(req.headers['content-type'] || '')) return reply(415, 'expected JSON');
  const ip = req.socket.remoteAddress || '?', now = Date.now();
  const hits = (recHits.get(ip) || []).filter(x => now - x < 3600e3);
  if (hits.length >= MAX_RECORDS_PER_HOUR) return reply(429, 'too many records');
  let size = 0; const chunks = [];
  req.on('data', c => { size += c.length; if (size > MAX_RECORD) { reply(413, 'record too large'); req.destroy(); } else chunks.push(c); });
  req.on('end', () => {
    if (res.headersSent) return;
    let r; try { r = JSON.parse(Buffer.concat(chunks).toString('utf8')); } catch (e) { return reply(400, 'bad JSON'); }
    const err = checkRecord(r, games.map(g => g.id)); if (err) return reply(400, 'bad record: ' + err);
    fs.mkdirSync(RECORDS_DIR, { recursive: true });
    if (fs.readdirSync(RECORDS_DIR).length >= MAX_RECORD_FILES) return reply(507, 'record storage full');
    const name = `${r.game}-${new Date(r.endedAt).toISOString().slice(0, 19).replace(/[:T]/g, '-')}-${r.id}.json`;
    fs.writeFile(path.join(RECORDS_DIR, name), JSON.stringify(r), { flag: 'wx' }, e => {   // never overwrite
      if (e) return reply(e.code === 'EEXIST' ? 409 : 500, e.code === 'EEXIST' ? 'already saved' : 'could not save');
      hits.push(now); recHits.set(ip, hits);
      console.log('saved game record', name);
      res.writeHead(201, { 'Content-Type': 'application/json' }); res.end(JSON.stringify({ saved: name, ratings: ratingReply(r) }));
    });
  });
}
const MAX_MSG = 512 * 1024;          // a game state view is a few KB; this is generous
const MAX_PEERS = 8;                 // per room (game allows 5 incl. host; leaves room for reconnects)
const MAX_ROOMS = 200;

// ---- host migration (running games) ----
// The host's page sends the full game state after every change ({op:'snapshot'}); we keep only the latest per room,
// in memory and in a file (server/snapshots/<room>.json, $SNAPSHOT_DIR), so a server restart doesn't lose it.
// If the host of a running game disconnects, the players stay connected and are told so ({op:'host-lost'}). If the
// host is back within HOST_GRACE (their normal Resume), nothing changes. Otherwise the next connected human (seat
// order after the host; players say who they are with {op:'whoami', token}) gets {op:'promote', key, snapshot}
// and re-registers the room as host with that one-time key; everyone else gets {op:'host-back'} and says hello again.
// The old host's page, resuming later, is told the room was taken over (error 'taken', migrated) and rejoins its seat.
// Lobbies have no snapshot: if the lobby's host leaves, the room closes and the players' pages hand over by themselves.
const HOST_GRACE = +process.env.HOST_GRACE_MS || 30000;
const PROMOTE_WAIT = +process.env.PROMOTE_WAIT_MS || 15000;     // the picked player must take over within this
const MAX_SNAPSHOT = 2 * 1024 * 1024;                          // a game state is ~10–200 KB
const ORPHAN_TTL = 60 * 60 * 1000;                             // a hostless room with nobody in it goes after 1 h
const SNAP_DIR = process.env.SNAPSHOT_DIR || path.join(__dirname, 'snapshots');
const snapFile = id => path.join(SNAP_DIR, id + '.json');

// Inject the transport switch so the page uses this server instead of PeerJS.
// Pages are read on every request, so a `git pull` is live without a restart.
function servePage(res, file) {
  fs.readFile(path.join(ROOT, file), 'utf8', (err, html) => {
    if (err) { res.writeHead(500); return res.end(file + ' not found — run the build or `git pull`'); }
    html = html.replace('<head>', '<head><script>window.AMBER_TRANSPORT="ws";</script>');
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-cache' });
    res.end(html);
  });
}

const server = http.createServer((req, res) => {
  const url = (req.url || '/').split('?')[0];
  if (req.method === 'GET' && PAGES[url]) return servePage(res, PAGES[url]);
  if (req.method === 'GET' && REDIRECTS[url]) { res.writeHead(301, { Location: REDIRECTS[url] }); return res.end(); }
  if (req.method === 'GET' && url === '/games.json') { res.writeHead(200, { 'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-cache' }); return res.end(GAMES_JSON); }
  if (req.method === 'POST' && url === '/records') return saveRecord(req, res);
  if (req.method === 'GET' && url.startsWith('/stats/')) return serveStats(req, res, url);
  if (url === '/health') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end(`ok rooms=${rooms.size} snapshots=${[...rooms.values()].filter(r => r.snapshot).length}\n`); }
  res.writeHead(404); res.end('not found');
});

// rooms: room id -> { host: ws|null, peers: Map<connId, ws>, tokens: Map<connId, token>, snapshot: string|null,
//   lostAt, orphanTimer, promote: {key, cid, timer}|null, skip: Set<connId>, migrated }
const rooms = new Map();
const newRoom = () => ({ host: null, peers: new Map(), tokens: new Map(), snapshot: null, lostAt: 0, orphanTimer: null, promote: null, skip: new Set(), migrated: false, writeTimer: null });
let nextId = 1;
const send = (ws, obj) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); };

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: MAX_SNAPSHOT + 64 * 1024 });

wss.on('connection', (ws) => {
  ws.isAlive = true;
  ws.on('pong', () => { ws.isAlive = true; });
  ws.role = null;     // 'host' | 'peer'
  ws.room = null;
  ws.cid = null;

  ws.on('message', (raw) => {
    let m; try { m = JSON.parse(raw); } catch (e) { return; }
    if (!m || typeof m !== 'object') return;

    if (m.op === 'host' && !ws.role) {
      if (typeof m.room !== 'string' || !ROOM_RE.test(m.room)) return send(ws, { op: 'error', code: 'bad-room' });
      let r = rooms.get(m.room);
      if (r && r.host && r.host.readyState === 1) return send(ws, { op: 'error', code: 'taken', migrated: r.migrated });
      // while the room is being handed to another player only they (with the key) may take it
      if (r && r.promote && m.key !== r.promote.key) return send(ws, { op: 'error', code: 'taken', migrated: true });
      if (!r) { if (rooms.size >= MAX_ROOMS) return send(ws, { op: 'error', code: 'full' }); r = newRoom(); rooms.set(m.room, r); }
      return attachHost(m.room, r, ws, m.key);
    }

    if (m.op === 'join' && !ws.role) {
      const r = typeof m.room === 'string' && rooms.get(m.room);
      if (!r || (!r.snapshot && !(r.host && r.host.readyState === 1))) return send(ws, { op: 'error', code: 'no-room' });
      if (r.peers.size >= MAX_PEERS) return send(ws, { op: 'error', code: 'full' });
      ws.role = 'peer'; ws.room = m.room; ws.cid = 'c' + (nextId++);
      r.peers.set(ws.cid, ws);
      send(ws, { op: 'joined' });
      if (r.host) send(r.host, { op: 'peer-open', id: ws.cid });
      else send(ws, { op: 'host-lost' });          // a running game whose host is away
      return;
    }

    if (m.op === 'whoami' && ws.role === 'peer') {
      const r = rooms.get(ws.room); if (r) r.tokens.set(ws.cid, String(m.token || '').slice(0, 64));
      return;
    }

    if (m.op === 'snapshot' && ws.role === 'host') {
      const r = rooms.get(ws.room); if (!r || r.host !== ws) return;
      if (m.over) return dropSnapshot(ws.room, r);
      if (typeof m.data !== 'string' || m.data.length > MAX_SNAPSHOT) return send(ws, { op: 'error', code: 'snapshot-too-big' });
      r.snapshot = m.data;
      if (!r.writeTimer) r.writeTimer = setTimeout(() => { r.writeTimer = null; if (r.snapshot && rooms.get(ws.room) === r) writeSnapshot(ws.room, r); }, 1000);
      return;
    }

    if (m.op === 'msg') {
      const r = rooms.get(ws.room); if (!r || raw.length > MAX_MSG) return;
      if (ws.role === 'peer') return send(r.host, { op: 'msg', from: ws.cid, data: m.data });
      if (ws.role === 'host' && r.host === ws) return send(r.peers.get(m.to), { op: 'msg', data: m.data });
    }

    if (m.op === 'kick' && ws.role === 'host') {
      const r = rooms.get(ws.room); const p = r && r.host === ws && r.peers.get(m.id);
      if (p) p.close();
    }
  });

  ws.on('close', () => {
    const r = rooms.get(ws.room); if (!r) return;
    if (ws.role === 'host' && r.host === ws) {
      if (r.snapshot) hostLost(ws.room, r);           // running game: wait for the host, then hand it over
      else closeRoom(ws.room, r);                      // lobby: the players' pages hand it over themselves
    } else if (ws.role === 'peer' && r.peers.get(ws.cid) === ws) {
      r.peers.delete(ws.cid); r.tokens.delete(ws.cid);
      if (r.host) send(r.host, { op: 'peer-close', id: ws.cid });
      if (r.promote && r.promote.cid === ws.cid) { clearTimeout(r.promote.timer); r.promote = null; promote(ws.room); }
    }
  });
});

// Host left: drop the room. Players' pages keep retrying, so a host who reloads and
// clicks "Resume" gets everyone back automatically.
function closeRoom(id, r) {
  rooms.delete(id);
  clearTimeout(r.orphanTimer); clearTimeout(r.writeTimer); if (r.promote) clearTimeout(r.promote.timer);
  dropSnapshot(id, r);
  for (const p of r.peers.values()) { try { p.close(); } catch (e) {} }
  if (r.host && r.host.readyState === 1) { try { r.host.close(); } catch (e) {} }
}
// a host (the old one resuming, or the promoted player) takes the room; the players stay connected
function attachHost(id, r, ws, key) {
  clearTimeout(r.orphanTimer); r.orphanTimer = null;
  if (r.promote && key === r.promote.key) { clearTimeout(r.promote.timer); r.promote = null; r.migrated = true; }
  if (r.host && r.host !== ws) { try { r.host.close(); } catch (e) {} }
  r.host = ws; ws.role = 'host'; ws.room = id; r.skip.clear();
  send(ws, { op: 'hosted', room: id });
  for (const [cid, p] of r.peers) { send(ws, { op: 'peer-open', id: cid }); send(p, { op: 'host-back' }); }
}
function hostLost(id, r) {
  r.host = null; r.lostAt = Date.now();
  for (const p of r.peers.values()) send(p, { op: 'host-lost' });
  clearTimeout(r.orphanTimer);
  r.orphanTimer = setTimeout(() => promote(id), HOST_GRACE);
}
// the next connected human after the old host's seat, by the tokens in the snapshot
function successor(r) {
  let g; try { g = JSON.parse(r.snapshot); } catch (e) { return null; }
  const players = g.players || [], old = g.hostId || 'host', seat = Math.max(0, players.findIndex(p => p.id === old)), n = players.length;
  for (let k = 1; k <= n; k++) {
    const p = players[(seat + k) % n];
    if (!p || p.bot || p.id === old || !p.token) continue;
    for (const [cid, tok] of r.tokens) { const ws = r.peers.get(cid); if (tok === p.token && ws && ws.readyState === 1 && !r.skip.has(cid)) return { cid, ws }; }
  }
  return null;
}
function promote(id) {
  const r = rooms.get(id); if (!r || r.host || r.promote) return;
  r.orphanTimer = null;
  if (!r.snapshot) return closeRoom(id, r);
  const c = successor(r);
  if (!c) {   // nobody to hand it to yet: keep waiting (players may still come back), give up after ORPHAN_TTL
    if (!r.peers.size && Date.now() - r.lostAt > ORPHAN_TTL) return closeRoom(id, r);
    r.orphanTimer = setTimeout(() => promote(id), 5000);
    return;
  }
  const key = Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
  r.promote = { key, cid: c.cid, timer: setTimeout(() => { r.promote = null; r.skip.add(c.cid); promote(id); }, PROMOTE_WAIT) };
  console.log('host of', id, 'left: handing the game to player', c.cid);
  send(c.ws, { op: 'promote', key, snapshot: r.snapshot });
}
function writeSnapshot(id, r) {
  try { fs.mkdirSync(SNAP_DIR, { recursive: true }); fs.writeFileSync(snapFile(id), r.snapshot); } catch (e) { console.warn('snapshot not saved:', e.message); }
}
function dropSnapshot(id, r) {
  r.snapshot = null; clearTimeout(r.writeTimer); r.writeTimer = null;
  try { fs.unlinkSync(snapFile(id)); } catch (e) {}
}
// after a restart: running games from the snapshot files wait for their host (or a successor) again
try {
  for (const name of fs.readdirSync(SNAP_DIR)) {
    const id = name.replace(/\.json$/, '');
    if (!ROOM_RE.test(id)) continue;
    const r = newRoom(); r.snapshot = fs.readFileSync(path.join(SNAP_DIR, name), 'utf8'); r.lostAt = Date.now();
    rooms.set(id, r); r.orphanTimer = setTimeout(() => promote(id), HOST_GRACE);
  }
  if (rooms.size) console.log('restored', rooms.size, 'running game(s) from snapshots');
} catch (e) {}

// Heartbeat: drop dead connections (closed laptops, lost Wi-Fi) within ~1 min.
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false; try { ws.ping(); } catch (e) {}
  }
}, 30000);

server.listen(PORT, HOST, () => console.log(`Game server on http://${HOST}:${server.address().port}/ (${games.map(g => g.title).join(', ')})`));
