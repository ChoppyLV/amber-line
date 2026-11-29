// Self-hosted server for the board games (Amber Line, Driftholm): serves the pages and relays game messages over WebSocket.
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

const PORT = +process.env.PORT || 8080;
const HOST = process.env.HOST || '0.0.0.0';
const ROOT = path.join(__dirname, '..');
// Same URL layout as GitHub Pages, so the pages' relative links work unchanged.
// Only these pages are served; everything else is 404.
const PAGES = {
  '/': 'index.html',                    // Amber Line
  '/index.html': 'index.html',
  '/home/': 'home/index.html',          // game picker
  '/driftholm/': 'driftholm/index.html',
};
const REDIRECTS = { '/home': '/home/', '/driftholm': '/driftholm/' };
const ROOM_RE = /^(amberline|driftholm)-v1-[A-Z0-9]{4}$/;
const MAX_MSG = 512 * 1024;          // a game state view is a few KB; this is generous
const MAX_PEERS = 8;                 // per room (game allows 5 incl. host; leaves room for reconnects)
const MAX_ROOMS = 200;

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
  if (url === '/health') { res.writeHead(200, { 'Content-Type': 'text/plain' }); return res.end(`ok rooms=${rooms.size}\n`); }
  res.writeHead(404); res.end('not found');
});

// rooms: room id -> { host: ws, peers: Map<connId, ws> }
const rooms = new Map();
let nextId = 1;
const send = (ws, obj) => { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); };

const wss = new WebSocketServer({ server, path: '/ws', maxPayload: MAX_MSG });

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
      const existing = rooms.get(m.room);
      if (existing && existing.host.readyState === 1) return send(ws, { op: 'error', code: 'taken' });
      if (!existing && rooms.size >= MAX_ROOMS) return send(ws, { op: 'error', code: 'full' });
      if (existing) closeRoom(m.room, existing);           // stale host: replace it
      rooms.set(m.room, { host: ws, peers: new Map() });
      ws.role = 'host'; ws.room = m.room;
      return send(ws, { op: 'hosted', room: m.room });
    }

    if (m.op === 'join' && !ws.role) {
      const r = typeof m.room === 'string' && rooms.get(m.room);
      if (!r || r.host.readyState !== 1) return send(ws, { op: 'error', code: 'no-room' });
      if (r.peers.size >= MAX_PEERS) return send(ws, { op: 'error', code: 'full' });
      ws.role = 'peer'; ws.room = m.room; ws.cid = 'c' + (nextId++);
      r.peers.set(ws.cid, ws);
      send(ws, { op: 'joined' });
      return send(r.host, { op: 'peer-open', id: ws.cid });
    }

    if (m.op === 'msg') {
      const r = rooms.get(ws.room); if (!r) return;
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
    if (ws.role === 'host' && r.host === ws) closeRoom(ws.room, r);
    else if (ws.role === 'peer' && r.peers.get(ws.cid) === ws) {
      r.peers.delete(ws.cid);
      send(r.host, { op: 'peer-close', id: ws.cid });
    }
  });
});

// Host left: drop the room. Players' pages keep retrying, so a host who reloads and
// clicks "Resume" gets everyone back automatically.
function closeRoom(id, r) {
  rooms.delete(id);
  for (const p of r.peers.values()) { try { p.close(); } catch (e) {} }
  if (r.host.readyState === 1) { try { r.host.close(); } catch (e) {} }
}

// Heartbeat: drop dead connections (closed laptops, lost Wi-Fi) within ~1 min.
setInterval(() => {
  for (const ws of wss.clients) {
    if (!ws.isAlive) { ws.terminate(); continue; }
    ws.isAlive = false; try { ws.ping(); } catch (e) {}
  }
}, 30000);

server.listen(PORT, HOST, () => console.log(`Amber Line server on http://${HOST}:${PORT}/`));
